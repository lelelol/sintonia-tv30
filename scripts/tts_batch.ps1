param(
  [Parameter(Mandatory = $true)]
  [string]$ManifestPath
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Speech

$jsonText = Get-Content -Path $ManifestPath -Raw -Encoding UTF8
$items = $jsonText | ConvertFrom-Json

$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$voices = $synth.GetInstalledVoices()
$ptVoice = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like "pt-BR*" } | Select-Object -First 1
if ($null -ne $ptVoice) {
  $synth.SelectVoice($ptVoice.VoiceInfo.Name)
}
$synth.Rate = 1
$synth.Volume = 100

foreach ($item in $items) {
  $outDir = Split-Path -Path $item.wav -Parent
  if (-not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
  }
  $synth.SetOutputToWaveFile($item.wav)
  $synth.Speak([string]$item.text)
  $synth.SetOutputToNull()
}

$synth.Dispose()
Write-Output ("TTS_OK:" + $items.Count)
