using Microsoft.Playwright;
using System.Text.RegularExpressions;
using System.Globalization;

sealed class LinkedInImporter(string profileRoot)
{
    const string Tracker = "https://www.linkedin.com/jobs-tracker/?stage=applied";
    readonly SemaphoreSlim gate = new(1, 1);

    public static string? ListingKey(string? company, string? position)
    {
        static string Normalize(string? value) =>
            Regex.Replace(value?.Trim() ?? "", @"\s+", " ")
                .Replace('İ', 'i').Replace('I', 'i').Replace('ı', 'i')
                .ToLowerInvariant();
        var companyName = Normalize(company);
        var title = Normalize(position);
        return companyName.Length > 0 && title.Length > 0 ? companyName + "\n" + title : null;
    }

    public async Task<ScanResult> Scan(CancellationToken token, bool test = false, HashSet<string>? knownIds = null,
        HashSet<string>? knownKeys = null)
    {
        if (!await gate.WaitAsync(0, token)) throw new ImportException("Başka bir aktarım devam ediyor.");
        try
        {
            using var playwright = await Playwright.CreateAsync();
            await using var context = await Launch(playwright, test);
            var page = context.Pages.FirstOrDefault() ?? await context.NewPageAsync();
            if (test) await LinkedInCheck.Mock(page);
            await page.GotoAsync(Tracker, new() { WaitUntil = WaitUntilState.DOMContentLoaded });
            return await Read(page, token, knownIds, knownKeys);
        }
        finally { gate.Release(); }
    }

    private async Task<IBrowserContext> Launch(IPlaywright driver, bool headless)
    {
        // Never share a user-data directory between browsers or with the user's daily profile.
        var channel = HasChrome() ? "chrome" : "msedge";
        var path = Path.GetFullPath(Path.Combine(profileRoot, channel));
        try
        {
            return await driver.Chromium.LaunchPersistentContextAsync(path, new()
            {
                Channel = channel, Headless = headless, AcceptDownloads = false
            });
        }
        catch (PlaywrightException)
        {
            throw new ImportException("Job Tracker profili açılamadı. Önceki tarama penceresini kapatıp Chrome veya Edge kurulumunu kontrol edin.");
        }
    }

    private static bool HasChrome()
    {
        if (OperatingSystem.IsMacOS())
            return File.Exists("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");

        if (OperatingSystem.IsLinux())
            return File.Exists("/opt/google/chrome/chrome");

        return new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86,
            Environment.SpecialFolder.LocalApplicationData }.Any(folder =>
                File.Exists(Path.Combine(Environment.GetFolderPath(folder), "Google", "Chrome", "Application", "chrome.exe")));
    }

    static bool OnLinkedIn(string url) => Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme == "https" && uri.Host is "www.linkedin.com" or "linkedin.com";

    static async Task<ScanResult> Read(IPage page, CancellationToken token, HashSet<string>? knownIds,
        HashSet<string>? knownKeys = null)
    {
        var deadline = DateTime.UtcNow.AddMinutes(5);
        var jobs = new Dictionary<string, LinkedInJob>();
        var redirected = false;
        var idle = 0;
        var pendingNext = false;
        var partial = false;
        while (DateTime.UtcNow < deadline)
        {
            await Task.Delay(1000, token);
            if (page.IsClosed) throw new ImportException("Tarayıcı kapatıldı.");
            if (!OnLinkedIn(page.Url)) continue;
            var path = new Uri(page.Url).AbsolutePath;
            if (path.StartsWith("/feed") && !redirected)
            {
                redirected = true;
                await page.GotoAsync(Tracker, new() { WaitUntil = WaitUntilState.DOMContentLoaded });
                continue;
            }
            if (!path.StartsWith("/jobs-tracker") && !path.StartsWith("/my-items/saved-jobs")
                && !path.StartsWith("/jobs/tracker") && !path.StartsWith("/jobs/job-tracker")) continue;
            Snapshot snapshot;
            try
            {
                var data = await page.EvaluateAsync<System.Text.Json.JsonElement>(Extract);
                snapshot = System.Text.Json.JsonSerializer.Deserialize<Snapshot>(data)!;
            }
            catch (PlaywrightException ex) when (ex.Message.Contains("Execution context was destroyed")) { continue; }
            if (!snapshot.Applied)
            {
                if (snapshot.HasTab)
                {
                    var tab = page.Locator("button:visible,a:visible,[role=tab]:visible,[role=radio]:visible")
                        .Filter(new() { HasTextRegex = new Regex(@"^\s*(Applied|Başvurulanlar|Başvuruldu|Başvurduklarım|Başvurulan)(\s*\(\d+\))?\s*$", RegexOptions.IgnoreCase) }).First;
                    if (await tab.IsVisibleAsync()) await tab.ClickAsync(new() { Timeout = 3000 });
                }
                continue;
            }
            if (snapshot.Empty && jobs.Count == 0) return new([], false);
            if (snapshot.Cards.Length == 0 && jobs.Count == 0)
            {
                if (++idle > 18) throw new ImportException("Başvurulanlar sekmesinde ilan kartı okunamadı. Sayfa düzeni değişmiş olabilir.");
                continue;
            }
            var before = jobs.Count;
            foreach (var card in snapshot.Cards)
            {
                if (card.Position.Length == 0)
                {
                    if (knownIds?.Contains(card.Id) == true) return new([..jobs.Values], partial, true);
                    partial = true;
                    continue;
                }
                jobs[card.Id] = jobs.TryGetValue(card.Id, out var old)
                    ? old with { Activity = old.Activity | card.Activity, Location = old.Location ?? card.Location,
                        WorkMode = old.WorkMode ?? card.WorkMode }
                    : card.ToJob();
                var key = ListingKey(card.Company, card.Position);
                if (knownIds?.Contains(card.Id) == true || (key != null && knownKeys?.Contains(key) == true))
                    return new([..jobs.Values], partial, true);
            }
            if (jobs.Count > before) { idle = 0; pendingNext = false; }
            else idle++;
            if (pendingNext)
            {
                if (idle >= 8) return new([..jobs.Values], true);
                continue;
            }
            if (idle < 3) continue;
            var next = page.Locator("main button:visible, main a:visible, [role=main] button:visible")
                .Filter(new() { HasTextRegex = new Regex(@"^\s*(Next|Sonraki|İleri|Daha fazla göster|Show more results)\s*$", RegexOptions.IgnoreCase) })
                .Or(page.Locator("main [aria-label='Next']:visible,main [aria-label='Sonraki']:visible,main [aria-label='İleri']:visible")).First;
            if (!await next.IsVisibleAsync() || !await next.IsEnabledAsync()) return new([..jobs.Values], partial);
            await next.ClickAsync(new() { Timeout = 5000 });
            idle = 0;
            pendingNext = true;
        }
        if (jobs.Count > 0) return new([..jobs.Values], true);
        throw new ImportException("Süre doldu. Giriş yapıp Job Tracker → Başvurulanlar sekmesini açın.");
    }

    record Snapshot(bool Applied, bool HasTab, bool Empty, BrowserCard[] Cards);

    static readonly string Extract = LoadExtractor();

    static string LoadExtractor()
    {
        using var reader = new StreamReader(typeof(LinkedInImporter).Assembly.GetManifestResourceStream("LinkedInExtract.js")!);
        return "() => " + reader.ReadToEnd();
    }

    internal static DateOnly? ParseDate(string text)
    {
        var today = DateOnly.FromDateTime(DateTime.Today);
        var value = text.ToLowerInvariant();
        if (Regex.IsMatch(value, @"\b(today|bugün|just now|az önce)\b")) return today;
        if (Regex.IsMatch(value, @"\b(yesterday|dün)\b")) return today.AddDays(-1);
        var match = Regex.Match(value, @"\b(\d{1,3}|a|an|bir)\s*(minutes?|hours?|days?|weeks?|months?|years?|mo|dakika|saat|gün|hafta|ay|yıl|[hdwmy])\b");
        if (match.Success)
        {
            var n = int.TryParse(match.Groups[1].Value, out var number) ? number : 1;
            return match.Groups[2].Value switch {
                "day" or "days" or "gün" or "d" => today.AddDays(-n),
                "week" or "weeks" or "hafta" or "w" => today.AddDays(-7*n),
                "month" or "months" or "mo" or "ay" => today.AddMonths(-n),
                "year" or "years" or "yıl" or "y" => today.AddYears(-n),
                "hour" or "hours" or "saat" or "h" => DateOnly.FromDateTime(DateTime.Now.AddHours(-n)),
                _ => DateOnly.FromDateTime(DateTime.Now.AddMinutes(-n))
            };
        }
        var date = Regex.Replace(value, @"\b(applied|on|başvuruldu|tarihinde)\b", "").Trim(' ', '·', ':');
        if (Regex.IsMatch(date, @"\b\d{4}\b"))
            foreach (var culture in new[] { "tr-TR", "en-US" })
                if (DateOnly.TryParse(date, CultureInfo.GetCultureInfo(culture), out var parsed) && parsed <= today)
                    return parsed;
        return null;
    }
}


