# Copy this file to tools\deploy.config.ps1 and fill it in.
# deploy.config.ps1 is gitignored. Do NOT put your password here;
# the script makes ssh ask for it each time (or use an SSH key).

$HostName = "your-server-hostname-or-ip"   # cPanel > "SSH Access" or your FastComet welcome email
$Port     = 17177                          # FastComet's SSH port is usually 17177
$User     = "your-cpanel-username"
$Remote   = "public_html/solunar"          # folder on the server, relative to your home dir
