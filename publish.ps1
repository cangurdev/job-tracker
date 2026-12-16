$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    dotnet publish server -c Release -r win-x64 --self-contained true -o release --source https://api.nuget.org/v3/index.json -p:PublishSingleFile=true -p:IncludeAllContentForSelfExtract=true -p:DebugType=None -p:EnableCompressionInSingleFile=true
    if ($LASTEXITCODE) { throw 'Publish failed' }
} finally {
    Pop-Location
}


