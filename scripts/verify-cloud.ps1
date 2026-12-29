param([Parameter(Mandatory=$true)][string]$Executable)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$testDirectory = Join-Path ([IO.Path]::GetTempPath()) ('openvoice-check-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $testDirectory | Out-Null
$audioPath = Join-Path $testDirectory 'synthetic-speech.wav'
$synthesizer = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    $synthesizer.SetOutputToWaveFile($audioPath)
    $synthesizer.Speak('Open Voice makes it easy to capture a clear thought.')
    $synthesizer.Dispose()
    & $Executable --verify-cloud $audioPath
    exit $LASTEXITCODE
} finally {
    $synthesizer.Dispose()
    if (Test-Path -LiteralPath $audioPath) { Remove-Item -LiteralPath $audioPath }
    Remove-Item -LiteralPath $testDirectory
}
