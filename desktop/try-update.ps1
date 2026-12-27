# Run in CI, with the app installed: makes a next version out of it, signs it, serves it from here, and has the installed app update
# itself to it the way it does at home. A file is changed, one is new, one is gone, and the program is another one.
param([string]$Dir, [string]$Exe, [string]$Next)
$ErrorActionPreference = 'Stop'
$work = Join-Path $env:RUNNER_TEMP 'next'; $page = Join-Path $work 'page'; $site = Join-Path $work 'site'
New-Item -ItemType Directory -Force $page | Out-Null
robocopy (Join-Path $Dir 'site') $site /E /NFL /NDL /NJH /NJS /NP | Out-Null
Add-Content (Join-Path $site 'create.html') '<!-- the next one -->'
Set-Content (Join-Path $site 'brand-new.txt') 'new'
$gone = Get-ChildItem (Join-Path $site 'sounds') -File | Select-Object -First 1; Remove-Item $gone.FullName
$bytes = [IO.File]::ReadAllBytes($Exe) + [byte[]](1..64); $exe2 = Join-Path $work 'next.exe'; [IO.File]::WriteAllBytes($exe2, $bytes)
$last = (Resolve-Path desktop/update/update.json).Path
node desktop/make-update.mjs files $site $Next $last $page
node desktop/make-update.mjs program $exe2 another $last $page
$env:FL_SIGN = (Join-Path $page 'site.json') -replace '\\', '/'
bash -c 'cd desktop && TAURI_PRIVATE_KEY="$TAURI_SIGNING_PRIVATE_KEY" npx tauri signer sign -p "$TAURI_SIGNING_PRIVATE_KEY_PASSWORD" "$FL_SIGN" < /dev/null'
if ($LASTEXITCODE -ne 0) { throw 'The next version could not be signed.' }
node desktop/make-update.mjs letter (Join-Path $page 'site.json.sig') $page
Get-ChildItem $page | Format-Table Name, Length

# what earlier updates left behind
$left = Join-Path $env:TEMP 'Framework Labs-1.0.1-updater-Ab12'; New-Item -ItemType Directory -Force $left | Out-Null; Set-Content (Join-Path $left 'Framework Labs-1.0.1-installer.exe') 'old'
Set-Content (Join-Path $Dir 'site\_next\static\stale.js') 'old'

$server = Start-Process node -ArgumentList 'desktop/range-server.mjs', $page, '9017' -PassThru -NoNewWindow
$env:FL_UPDATE_PAGE = 'http://127.0.0.1:9017'
$h = @{ 'X-FL-App' = '1' }
Start-Process -FilePath $Exe
function Wait-For($what, $seconds, $test) { for ($i = 0; $i -lt $seconds; $i++) { Start-Sleep 1; try { if (& $test) { Write-Host "$what after $i s"; return } } catch {} }; throw "$what did not happen in $seconds s" }
Wait-For 'The app is up' 60 { (Invoke-RestMethod 'http://127.0.0.1:47321/__app/update' -Headers $h -TimeoutSec 5).available }
$u = Invoke-RestMethod 'http://127.0.0.1:47321/__app/update' -Headers $h; Write-Host "offered: $($u | ConvertTo-Json -Compress)"
if ($u.version -ne $Next) { throw 'The wrong version is offered.' }
if ($u.bytes -gt 60MB) { throw 'The update carries far more than what is new.' }
$old = (Get-Process ([IO.Path]::GetFileNameWithoutExtension($Exe)) | Select-Object -First 1).Id
Invoke-RestMethod 'http://127.0.0.1:47321/__app/install' -Method Post -Headers $h | Out-Null
Wait-For 'The new version is up, at the old address' 120 { (Invoke-WebRequest 'http://127.0.0.1:47321/create' -UseBasicParsing -TimeoutSec 5).Content -match 'the next one' }
$p = Get-Process ([IO.Path]::GetFileNameWithoutExtension($Exe)); if (@($p).Count -ne 1 -or $p.Id -eq $old) { throw 'It did not restart cleanly.' }
if ((Get-Item $Exe).Length -ne $bytes.Length) { throw 'The program was not exchanged.' }
if ((Invoke-WebRequest 'http://127.0.0.1:47321/brand-new.txt' -UseBasicParsing).StatusCode -ne 200) { throw 'The new file is missing.' }
$u = Invoke-RestMethod 'http://127.0.0.1:47321/__app/update' -Headers $h; if ($u.available -or $u.current -ne $Next) { throw "It still says $($u | ConvertTo-Json -Compress)" }
Wait-For 'Everything old is cleared away' 60 { -not (Test-Path $left) -and -not (Test-Path (Join-Path $Dir 'site\_next\static\stale.js')) -and -not (Test-Path (Join-Path $Dir "site\sounds\$($gone.Name)")) -and -not (Test-Path ([IO.Path]::ChangeExtension($Exe, 'old'))) -and -not (Test-Path (Join-Path $Dir 'update')) }
Stop-Process -Name ([IO.Path]::GetFileNameWithoutExtension($Exe)) -Force; Stop-Process -Id $server.Id -Force
Write-Host 'The app updated itself, restarted, and tidied up.'
