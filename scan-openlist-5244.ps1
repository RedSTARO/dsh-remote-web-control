param(
    [string]$Subnet = '192.168.1',
    [int]$Start = 1,
    [int]$End = 254,
    [int]$Port = 5244,
    [int]$TimeoutMs = 800
)

$results = foreach ($n in $Start..$End) {
    $ip = "$Subnet.$n"
    $tcp = [System.Net.Sockets.TcpClient]::new()
    try {
        $connect = $tcp.ConnectAsync($ip, $Port)
        if (-not $connect.Wait($TimeoutMs) -or -not $tcp.Connected) { continue }

        # OpenList normally exposes an HTTP service; require a valid HTTP response.
        $http = [System.Net.Http.HttpClient]::new()
        $http.Timeout = [TimeSpan]::FromMilliseconds($TimeoutMs)
        try {
            $response = $http.GetAsync("http://$ip`:$Port/").GetAwaiter().GetResult()
            $body = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            $isOpenList = ($body -match '(?i)openlist|alist|file list|登录|管理')
            [PSCustomObject]@{
                IP = $ip
                Port = $Port
                HttpStatus = [int]$response.StatusCode
                OpenList = $isOpenList
                TitleOrMatch = if ($isOpenList) { 'OpenList/Alist-like response' } else { 'HTTP service (not identified)' }
            }
        } catch {
            [PSCustomObject]@{
                IP = $ip
                Port = $Port
                HttpStatus = $null
                OpenList = $false
                TitleOrMatch = 'TCP open, HTTP probe failed'
            }
        } finally { $http.Dispose() }
    } catch { }
    finally { $tcp.Dispose() }
}

$results | Format-Table -AutoSize
$matches = @($results | Where-Object OpenList)
Write-Host "`n确认疑似 OpenList 的主机: $($matches.Count)"
$matches | ForEach-Object { "http://$($_.IP):$($_.Port)/" }
