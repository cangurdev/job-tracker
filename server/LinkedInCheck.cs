using Microsoft.Playwright;

static class LinkedInCheck
{
    public static Task Mock(IPage page) => page.RouteAsync("**/*", route => route.FulfillAsync(new() {
        ContentType = "text/html; charset=utf-8",
        Body = """
            <main>
              <script>
                if (localStorage.getItem('mock-visited') !== 'yes') {
                  localStorage.setItem('mock-visited', 'yes')
                  document.addEventListener('DOMContentLoaded', () => document.querySelector('button[aria-label="Next"]').disabled = true)
                }
              </script>
              <button aria-pressed="true">Applied</button>
              <ul>
                <li><a href="/jobs/view/123/">Developer</a><div>Atlas</div><p>Applied 2 days ago</p><span>Application viewed</span></li>
                <li><a href="/jobs/view/789/"><img alt="Pusula logosu"></a>
                  <h3><a href="/jobs/view/789/"><span aria-hidden="true">Verified</span><strong>Data Analyst</strong></a></h3>
                  <div>İstanbul (Hibrit)</div><a href="/company/pusula/">Pusula</a><span>Resume downloaded</span></li>
                <li><a href="/jobs/view/800/"><strong>Backend Engineer</strong></a>
                  <div>Backend Engineer with verification</div><div>Verified</div><div>Bulut • Türkiye (Remote)</div></li>
                <li><a href="/jobs/view/4495316729/">Business Analyst (Verified job)</a>
                  <div>Business Analyst</div><div>Example Company</div><div>İstanbul</div></li>
                <li><a href="/jobs/view/901/">
                  <p><span>Product Engineer (Verified job)</span><span aria-hidden="true">Product Engineer </span></p>
                  <p>Turkcell · Istanbul, Türkiye (Hybrid)</p><p>Applied 3h ago</p><p>(Posted 11h ago)</p>
                </a><div>Application viewed</div><div>Resume downloaded</div></li>
                <li><a href="/jobs/view/902/"><p>Business Analyst</p><p>Accenture · Greater Istanbul (On-site)</p>
                  <p>Applied 2mo ago</p><p>(Reposted 3w ago)</p></a></li>
                <li><a href="/jobs/view/903/">Developer</a><div>(Posted 11h ago)</div></li>
              </ul>
              <button aria-label="Next" onclick="document.querySelector('ul').innerHTML=document.querySelector('template').innerHTML;this.disabled=true">Next</button>
              <template><li><a href="/jobs/view/designer-456/">Designer</a><div>Nova</div><p>1 hafta önce başvuruldu</p></li></template>
            </main>
            """
    }));

    public static async Task Run()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(60));
        var profile = Directory.CreateTempSubdirectory("job-check-").FullName;
        var incremental = await new LinkedInImporter(profile).Scan(timeout.Token, true, ["789"]);
        if (!incremental.StoppedAtKnown || incremental.Jobs is not [{ LinkedInId: "123", Activity: LinkedInActivity.Viewed },
            { LinkedInId: "789", Activity: LinkedInActivity.Downloaded }])
            throw new Exception("Expected the new job and activity of the stopping card");
        var listingProfile = Directory.CreateTempSubdirectory("job-check-").FullName;
        var knownListing = LinkedInImporter.ListingKey(" atlas ", "DEVELOPER");
        var incrementalListing = await new LinkedInImporter(listingProfile).Scan(timeout.Token, true,
            knownKeys: new HashSet<string> { knownListing! });
        if (!incrementalListing.StoppedAtKnown || incrementalListing.Jobs is not [{ LinkedInId: "123" }])
            throw new Exception("Expected the scan to stop at the saved listing without a LinkedIn id");
        // Only a returning profile can access the second mock page.
        var result = await new LinkedInImporter(profile).Scan(timeout.Token, true);
        var today = DateOnly.FromDateTime(DateTime.Today);
        if (result.Partial || result.Jobs.Count != 8 ||
            result.Jobs[0] is not { Company: "Atlas", LinkedInId: "123" } ||
            result.Jobs[0].AppliedOn != today.AddDays(-2) ||
            result.Jobs[1] is not { Company: "Pusula", Position: "Data Analyst", Location:"İstanbul", WorkMode:"hybrid" } ||
            result.Jobs[2] is not { Company: "Bulut", Position: "Backend Engineer", Location:"Türkiye", WorkMode:"remote" } ||
            result.Jobs[3] is not { Company: "Example Company", Position: "Business Analyst" } ||
            result.Jobs[4] is not { Company: "Turkcell", Position: "Product Engineer", DateText: "Applied 3h ago", Location:"Istanbul, Türkiye", WorkMode:"hybrid" } ||
            result.Jobs[4].Activity != (LinkedInActivity.Viewed | LinkedInActivity.Downloaded) ||
            result.Jobs[5].Activity != LinkedInActivity.None ||
            result.Jobs[5] is not { Company:"Accenture", Location:"Greater Istanbul", WorkMode:"onsite" } || result.Jobs[5].AppliedOn != today.AddMonths(-2) ||
            result.Jobs[6] is not { Company: "", AppliedOn: null } ||
            result.Jobs[7].AppliedOn != today.AddDays(-7))
            throw new Exception("LinkedIn parser failed");
        var store = new ApplicationStore(Path.Combine(Path.GetTempPath(), $"job-check-{Guid.NewGuid()}.db"));
        var complete = result.Jobs.Where(j => j.Company.Length > 0).ToList();
        if (store.Import(complete).Added != 7 || store.Import(complete).Added != 0 || store.List().Count != 7)
            throw new Exception("Duplicate check failed");
        Console.WriteLine("LinkedIn mock OK: profile persisted across browser restarts");
    }
}
