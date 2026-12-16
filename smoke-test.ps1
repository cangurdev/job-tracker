$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:15081'
$data = Join-Path $PSScriptRoot "server/obj/test-$([guid]::NewGuid())"
foreach ($run in 1,2) {
    $process = Start-Process -FilePath "$PSScriptRoot/release/JobTracker.exe" -ArgumentList "--urls $base --DataDirectory `"$data`"" -PassThru -WindowStyle Hidden -RedirectStandardError "$PSScriptRoot/server/obj/test.err" -RedirectStandardOutput "$PSScriptRoot/server/obj/test.log"
    try {
        for ($i = 0; $i -lt 20; $i++) {
            if ($process.HasExited) { throw (Get-Content "$PSScriptRoot/server/obj/test.err" -Raw) }
            try { $page = Invoke-WebRequest $base -UseBasicParsing; break }
            catch { if ($_.Exception.Response -or $i -eq 19) { throw }; Start-Sleep -Milliseconds 300 }
        }
        $assets = [regex]::Matches($page.Content, '/assets/[^"]+\.(js|css)')
        if ($assets.Count -lt 2) { throw 'Missing frontend' }
        foreach ($asset in $assets) {
            $file = Invoke-WebRequest "$base$($asset.Value)" -UseBasicParsing
            if (!$file.RawContentLength) { throw 'Empty asset' }
        }
        if ($run -eq 1) {
            $body = @{company='Test'; position='Developer'; appliedOn='2026-01-01'; status='applied'} | ConvertTo-Json
            Invoke-RestMethod "$base/api/applications" -Method Post -ContentType 'application/json' -Body $body | Out-Null
        }
        $jobs = Invoke-RestMethod "$base/api/applications"
        if ($jobs.Count -ne $run -or $jobs[0].company -ne 'Test') { throw 'SQLite check failed' }
        $entry = '[{"linkedInId":"9876","company":"Demo","position":"Engineer","appliedOn":"2025-12-01","dateText":""}]'
        $snapshot = '{"cards":[{"Id":"9876","Company":"Demo","Position":"Engineer","Date":"Applied 2 days ago"}],"partial":false}'
        $preview = Invoke-RestMethod "$base/api/linkedin/preview" -Method Post -ContentType 'application/json' -Body $snapshot -Headers @{'X-JobTracker'='import'}
        if ($preview.total -ne (2 - $run) -or $preview.jobs.Count -ne (2 - $run) -or
            ($run -eq 1 -and $preview.jobs[0].appliedOn -ne (Get-Date).AddDays(-2).ToString('yyyy-MM-dd'))) {
            throw 'Chrome preview failed'
        }
        $result = Invoke-RestMethod "$base/api/linkedin/import" -Method Post -ContentType 'application/json' -Body $entry -Headers @{'X-JobTracker'='import'}
        if ($result.added -ne (2 - $run) -or $result.jobs.Count -ne 2 -or $result.jobs[1].linkedInId -ne '9876') {
            throw 'LinkedIn import failed'
        }
        Write-Output "Run $run OK"
    } finally {
        if (!$process.HasExited) { $process.Kill(); $process.WaitForExit() }
    }
}

