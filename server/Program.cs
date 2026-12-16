using Microsoft.Extensions.FileProviders;

if (args is ["--check-linkedin"]) { await LinkedInCheck.Run(); return; }

var builder = WebApplication.CreateBuilder(new WebApplicationOptions {
    Args = args, ContentRootPath = AppContext.BaseDirectory
});
if (string.IsNullOrEmpty(builder.Configuration["urls"]))
    builder.WebHost.UseUrls("http://localhost:5080");

var directory = builder.Configuration["DataDirectory"] ?? Path.Combine(
    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "JobTracker");
Directory.CreateDirectory(directory);
var store = new ApplicationStore(Path.Combine(directory, "applications.db"));
var app = builder.Build();
app.MapLinkedIn(store, Path.Combine(directory, "BrowserProfiles"));

var web = new ManifestEmbeddedFileProvider(typeof(Program).Assembly);
app.UseStaticFiles(new StaticFileOptions { FileProvider = web });
app.MapGet("/", () => Results.Stream(web.GetFileInfo("index.html").CreateReadStream(), "text/html; charset=utf-8"));
app.MapGet("/api/applications", () => store.List());
app.MapPost("/api/applications", (ApplicationInput input) => Save(input, null));
app.MapPut("/api/applications/{id:long}", (long id, ApplicationInput input) => Save(input, id));
app.MapDelete("/api/applications", ([Microsoft.AspNetCore.Mvc.FromBody] DeleteRequest request) =>
{
    if (request.Jobs is not { Length: > 0 } || (!request.All && request.Jobs.Length != 1))
        return Results.BadRequest();
    if (!store.Delete(request)) return Results.Conflict();
    return Results.Ok(store.List());
});
app.Run();

IResult Save(ApplicationInput input, long? id)
{
    if (string.IsNullOrWhiteSpace(input.Company) || input.Company.Length > 120 ||
        string.IsNullOrWhiteSpace(input.Position) || input.Position.Length > 160 ||
        input.AppliedOn == DateOnly.MinValue || input.AppliedOn > DateOnly.FromDateTime(DateTime.Today) ||
        !ApplicationInput.ValidWorkplace(input.Location, input.WorkMode) ||
        input.Status is not ("applied" or "interview" or "offer" or "rejected"))
        return Results.BadRequest();

    var saved = store.Save(input, id);
    return saved is null ? Results.NotFound() : Results.Ok(saved);
}

record ApplicationInput(string Company, string Position, DateOnly? AppliedOn, string Status,
    string? Location = null, string? WorkMode = null)
{
    public static bool ValidWorkplace(string? location, string? workMode) =>
        location is not { Length: > 250 } && workMode is null or "hybrid" or "remote" or "onsite";
}
record DeleteRequest(bool All, JobApplication[] Jobs);
[Flags]
enum LinkedInActivity { None = 0, Viewed = 1, Downloaded = 2 }
record JobApplication(long Id, string Company, string Position, DateOnly? AppliedOn, string Status, string? LinkedInId = null,
    LinkedInActivity Activity = 0, string? Location = null, string? WorkMode = null);


