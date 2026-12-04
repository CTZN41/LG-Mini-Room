$ErrorActionPreference = 'Stop'
$folder = Join-Path $env:LOCALAPPDATA 'miniroom-ai-intake'
[void][IO.Directory]::CreateDirectory($folder)
$secret = Read-Host 'OpenAI API key (hidden)' -AsSecureString
try {
  if ($secret.Length -lt 16) { throw 'No valid key entered. Previous configuration was kept.' }
  $sealed = ConvertFrom-SecureString -SecureString $secret
  $file = Join-Path $folder 'openai.dpapi'
  [IO.File]::WriteAllText($file, $sealed)
  Write-Host 'Saved for this Windows user. The local review service will load it on the next AI request.'
} finally {
  $secret.Dispose()
}
