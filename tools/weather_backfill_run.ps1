# Runs the weather backfill while telling Windows not to sleep (the display may still turn off).
# Used by the SolunarWeatherBackfill scheduled task. The wake request ends when this script exits.
Add-Type -Namespace Win -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[void][Win.Power]::SetThreadExecutionState([uint32]2147483649)   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED (0x80000001; a hex literal reads as negative in PowerShell 5.1)
Set-Location (Join-Path $PSScriptRoot '..')
& node tools\weather_backfill.mjs
exit $LASTEXITCODE
