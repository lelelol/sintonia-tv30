param(
  [Parameter(Mandatory = $true)]
  [string]$ManifestPath
)

# Sintetiza cada fala com as vozes pt-BR do Windows (Maria e Daniel), variando velocidade e tom por papel.
$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Wait-Op($op, [Type]$type) { $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); $task.Wait(); $task.Result }

$items = Get-Content -Path $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$allVoices = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices

foreach ($item in $items) {
  $voice = $allVoices | Where-Object { $_.Language -eq 'pt-BR' -and $_.DisplayName -like "*$($item.voice)*" } | Select-Object -First 1
  if ($null -eq $voice) { throw "Voz pt-BR '$($item.voice)' não encontrada no Windows." }
  $synth.Voice = $voice
  $synth.Options.SpeakingRate = [double]$item.rate
  $synth.Options.AudioPitch = [double]$item.pitch
  $stream = Wait-Op ($synth.SynthesizeTextToStreamAsync([string]$item.text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  $count = Wait-Op ($reader.LoadAsync([uint32]$stream.Size)) ([uint32])
  $bytes = New-Object byte[] $count
  $reader.ReadBytes($bytes)
  [IO.File]::WriteAllBytes([string]$item.wav, $bytes)
}

Write-Output ("TTS_OK:" + $items.Count)
