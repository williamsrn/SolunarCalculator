# Runs the weather backfill while telling Windows not to sleep (the display may still turn off).
# Used by the SolunarWeatherBackfill scheduled task. The wake request ends when this script exits.
Add-Type -Namespace Win -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[void][Win.Power]::SetThreadExecutionState(0x80000001)   # ES_CONTINUOUS | ES_SYSTEM_REQUIRED
Set-Location (Join-Path $PSScriptRoot '..')
& node tools\weather_backfill.mjs
exit $LASTEXITCODE
