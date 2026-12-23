using System.Net;
using System.Text.RegularExpressions;

record LinkedInJob(string LinkedInId, string Company, string Position, DateOnly? AppliedOn, string DateText,
    string? PreviousCompany = null, string? PreviousPosition = null, LinkedInActivity Activity = 0,
    string? Location = null, string? WorkMode = null);
record ScanResult(List<LinkedInJob> Jobs, bool Partial, bool StoppedAtKnown = false);
record BrowserCard(string Id, string Company, string Position, string? Date, LinkedInActivity Activity = 0,
    string? Location = null, string? WorkMode = null)
{
    public LinkedInJob ToJob() => new(Id, Company, Position, LinkedInImporter.ParseDate(Date ?? ""), Date ?? "",
        Activity: Activity, Location: Location, WorkMode: WorkMode);
}
record BrowserScan(BrowserCard[] Cards, bool Partial, bool StoppedAtKnown = false);
sealed class ImportException(string message) : Exception(message);

static class LinkedInEndpoints
{
    public static void MapLinkedIn(this WebApplication app, ApplicationStore store, string profileRoot)
    {
        var importer = new LinkedInImporter(profileRoot);
        var group = app.MapGroup("/api/linkedin");
        group.AddEndpointFilter(async (context, next) =>
        {
            var http = context.HttpContext;
            if (http.Connection.RemoteIpAddress is not { } ip || !IPAddress.IsLoopback(ip)
                || http.Request.Host.Host is not ("localhost" or "127.0.0.1" or "[::1]")
                || http.Request.Headers["X-JobTracker"] != "import")
                return Results.StatusCode(403);
            return await next(context);
        });
        IResult Preview(ScanResult result, bool full)
        {
            var known = new Dictionary<string, JobApplication>();
            var savedListings = new Dictionary<string, JobApplication>();
            var saved = store.List();
            foreach (var old in saved)
            {
                if (!string.IsNullOrEmpty(old.LinkedInId)) known[old.LinkedInId] = old;
                else if (LinkedInImporter.ListingKey(old.Company, old.Position) is { } key) savedListings.TryAdd(key, old);
            }
            var jobs = new List<LinkedInJob>();
            var changes = new List<LinkedInJob>();
            int activityUpdates = 0, workplaceUpdates = 0;
            var stoppedAtKnown = result.StoppedAtKnown;
            foreach (var job in result.Jobs)
            {
                if (!known.TryGetValue(job.LinkedInId, out var old))
                {
                    if (LinkedInImporter.ListingKey(job.Company, job.Position) is { } key && savedListings.ContainsKey(key))
                    {
                        if (!full) { stoppedAtKnown = true; break; }
                        continue;
                    }
                    jobs.Add(job);
                    continue;
                }
                var activityChanged = (job.Activity & ~old.Activity) != 0;
                var workplaceChanged = (old.Location == null && !string.IsNullOrWhiteSpace(job.Location)) ||
                    (old.WorkMode == null && job.WorkMode != null);
                if (activityChanged) activityUpdates++;
                if (workplaceChanged) workplaceUpdates++;
                if (activityChanged || workplaceChanged) changes.Add(job);
                if (!full) { stoppedAtKnown = true; break; }
                var title = Regex.Replace(old.Position, @"\s*\((verified( job)?|doğrulanmış( iş ilanı| ilan)?)\)$",
                    "", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant).Trim();
                var misplacedPosting = Regex.IsMatch(old.Company.Trim(),
                    @"^\(?\s*(?:(?:re)?posted\s+.+?\s+ago|no longer accepting applications)\s*\)?$",
                    RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
                if ((misplacedPosting || title.Equals(old.Company, StringComparison.OrdinalIgnoreCase)) &&
                    title.Equals(job.Position, StringComparison.OrdinalIgnoreCase) &&
                    !string.IsNullOrWhiteSpace(job.Company) && !title.Equals(job.Company, StringComparison.OrdinalIgnoreCase))
                    jobs.Add(job with { PreviousCompany = old.Company, PreviousPosition = old.Position, AppliedOn = old.AppliedOn });
            }
            if (changes.Count > 0) store.MergeDetails(changes);
            return Results.Ok(new { jobs, total = stoppedAtKnown ? jobs.Count : result.Jobs.Count,
                result.Partial, stoppedAtKnown, activityUpdates, workplaceUpdates,
                refreshed = changes.Count > 0 ? store.List() : null });
        }
        group.MapPost("/preview", (BrowserScan scan, bool full = false) =>
        {
            if (scan.Cards is null || scan.Cards.Length > 5000 ||
                scan.Cards.Any(c => c is null || !Regex.IsMatch(c.Id ?? "", @"^[0-9]{1,20}\z") ||
                    c.Company is null || c.Position is null || (uint)c.Activity > 3 ||
                    !ApplicationInput.ValidWorkplace(c.Location, c.WorkMode))) return Results.BadRequest();
            return Preview(new(scan.Cards.DistinctBy(c => c.Id).Select(c => c.ToJob()).ToList(), scan.Partial, scan.StoppedAtKnown), full);
        });
        group.MapPost("/scan", async (CancellationToken token, bool full = false) =>
        {
            try
            {
                var saved = store.List();
                var ids = full ? null : saved.Select(j => j.LinkedInId).Where(id => !string.IsNullOrEmpty(id)).OfType<string>().ToHashSet();
                var keys = full ? null : saved.Where(j => string.IsNullOrEmpty(j.LinkedInId))
                    .Select(j => LinkedInImporter.ListingKey(j.Company, j.Position)).OfType<string>().ToHashSet();
                return Preview(await importer.Scan(token, knownIds: ids, knownKeys: keys), full);
            }
            catch (ImportException ex) { return Results.BadRequest(new { message = ex.Message }); }
            catch (Exception ex) when (!token.IsCancellationRequested)
            {
                app.Logger.LogWarning("LinkedIn scan failed ({Type})", ex.GetType().Name);
                return Results.Problem("Tarayıcı kapatıldı veya sayfa okunamadı. Edge ya da Chrome kurulumunu ve bağlantınızı kontrol edin.");
            }
        });
        group.MapPost("/import", (LinkedInJob[] jobs) =>
        {
            if (jobs.Length is 0 or > 5000 || jobs.Any(j => j is null ||
                !Regex.IsMatch(j.LinkedInId ?? "", @"^[0-9]{1,20}\z") ||
                string.IsNullOrWhiteSpace(j.Company) || j.Company.Length > 120 ||
                string.IsNullOrWhiteSpace(j.Position) || j.Position.Length > 160 ||
                !ApplicationInput.ValidWorkplace(j.Location, j.WorkMode) ||
                (uint)j.Activity > 3 || j.AppliedOn == DateOnly.MinValue ||
                j.AppliedOn > DateOnly.FromDateTime(DateTime.Today)))
                return Results.BadRequest();
            var (added, updated) = store.Import(jobs);
            return Results.Ok(new { added, updated, jobs = store.List() });
        });
    }
}

sealed partial class ApplicationStore
{
    public void MergeDetails(IEnumerable<LinkedInJob> changes)
    {
        using var db = Open();
        using var transaction = db.BeginTransaction();
        using var update = db.CreateCommand();
        update.Transaction = transaction;
        update.CommandText = """
            UPDATE applications SET activity = activity | $flags,
                location = COALESCE(location, $location), work_mode = COALESCE(work_mode, $mode)
            WHERE linkedin_job_id = $id
            """;
        foreach (var job in changes)
        {
            update.Parameters.Clear();
            BindWorkplace(update, job.Location, job.WorkMode);
            update.Parameters.AddWithValue("$flags", (int)job.Activity);
            update.Parameters.AddWithValue("$id", job.LinkedInId);
            update.ExecuteNonQuery();
        }
        transaction.Commit();
    }

    public (int Added, int Updated) Import(IEnumerable<LinkedInJob> jobs)
    {
        using var db = Open();
        using var transaction = db.BeginTransaction();
        using var command = db.CreateCommand();
        command.Transaction = transaction;
        command.CommandText = """
            INSERT INTO applications (linkedin_job_id, company, position, applied_on, status, activity, location, work_mode)
            VALUES ($id, $company, $position, $date, 'applied', $activity, $location, $mode)
            ON CONFLICT(linkedin_job_id) DO NOTHING
            """;
        using var repair = db.CreateCommand();
        repair.Transaction = transaction;
        repair.CommandText = """
            UPDATE applications SET company = $company, position = $position
            WHERE linkedin_job_id = $id AND company = $oldCompany AND position = $oldPosition
            """;
        int added = 0, updated = 0;
        foreach (var job in jobs)
        {
            if (job.PreviousCompany != null && job.PreviousPosition != null)
            {
                repair.Parameters.Clear();
                repair.Parameters.AddWithValue("$id", job.LinkedInId);
                repair.Parameters.AddWithValue("$company", job.Company.Trim());
                repair.Parameters.AddWithValue("$position", job.Position.Trim());
                repair.Parameters.AddWithValue("$oldCompany", job.PreviousCompany);
                repair.Parameters.AddWithValue("$oldPosition", job.PreviousPosition);
                updated += repair.ExecuteNonQuery();
                continue;
            }
            command.Parameters.Clear();
            BindWorkplace(command, job.Location, job.WorkMode);
            command.Parameters.AddWithValue("$id", job.LinkedInId);
            command.Parameters.AddWithValue("$activity", (int)job.Activity);
            command.Parameters.AddWithValue("$company", job.Company.Trim());
            command.Parameters.AddWithValue("$position", job.Position.Trim());
            command.Parameters.AddWithValue("$date", DateValue(job.AppliedOn));
            added += command.ExecuteNonQuery();
        }
        transaction.Commit();
        return (added, updated);
    }
}
