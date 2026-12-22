param([switch]$Test)
$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
New-Item -ItemType Directory -Path .build -Force | Out-Null
$version='1.0.2903.40'
if (!(Test-Path .build/sdk.zip)) {
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile .build/sdk.zip
}
if ((Get-FileHash .build/sdk.zip).Hash -ne 'EF128016DD1E51C59178C827ED5B8AA3322C57AFA8675D930F8109505542AD74'){throw 'Invalid SDK'}
if (!(Test-Path .build/sdk/lib/net462)) { Expand-Archive .build/sdk.zip .build/sdk }
$lib='.build/sdk/lib/net462/Microsoft.Web.WebView2'
$flags=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/r:System.Net.Http.dll',
"/r:$lib.Core.dll","/r:$lib.WinForms.dll","/resource:$lib.Core.dll,Microsoft.Web.WebView2.Core","/resource:$lib.WinForms.dll,Microsoft.Web.WebView2.WinForms",
'/resource:.build/sdk/build/native/x64/WebView2Loader.dll,loader','/resource:index.html,index.html','/resource:style.css,style.css','/win32icon:DropTier.ico','/resource:.build/sdk/LICENSE.txt,LICENSE.txt','/resource:.build/sdk/NOTICE.txt,NOTICE.txt')
if($Test){
    Get-Content -Encoding UTF8 app.js,test.js | Set-Content -Encoding UTF8 .build/check.js
    $flags+='/define:TEST','/out:.build/Check.exe','/resource:.build/check.js,app.js'
}else{
    $flags+='/out:DropTier.exe','/resource:app.js,app.js'
}
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" @flags DropTier.cs
if ($LASTEXITCODE -ne 0) {throw 'Compilation failed'}
