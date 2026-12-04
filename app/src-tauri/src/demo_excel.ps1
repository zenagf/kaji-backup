$ErrorActionPreference = 'Stop'
$excel = [Runtime.InteropServices.Marshal]::GetActiveObject('Excel.Application')
$path = [IO.Path]::GetFullPath($env:KAJI_DEMO_WORKBOOK)
$book = $excel.Workbooks | Where-Object { $_.FullName -eq $path } | Select-Object -First 1
if (!$book -or $excel.ActiveWorkbook.FullName -ne $path) { throw 'The rehearsal workbook is not active.' }
$sheet = $book.Worksheets.Item('Penjualan')
$data = $excel.Selection
if ($data.Address() -ne '$A$1:$B$5' -or $data.Worksheet.Name -ne $sheet.Name) {
    $data = $sheet.Range('A1:B5')
}
try { $existing = $sheet.Shapes.Item('KajiPenjualanChart') } catch { $existing = $null }
if (!$existing) {
    $shape = $sheet.Shapes.AddChart2(-1, 57, 185, 15, 430, 270, $true)
    $shape.Name = 'KajiPenjualanChart'
    $shape.Chart.SetSourceData($data)
    $shape.Chart.ChartTitle.Text = 'Penjualan per produk'
}
$chart = $sheet.Shapes.Item('KajiPenjualanChart').Chart
if ($chart.ChartType -ne 57 -or $chart.SeriesCollection(1).Points().Count -ne 4) {
    throw 'Excel did not verify the clustered bar chart.'
}
