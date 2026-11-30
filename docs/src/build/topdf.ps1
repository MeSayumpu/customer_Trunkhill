param([string]$Docx)
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
$word.Visible = $false
$word.DisplayAlerts = 0
try {
  $doc = $word.Documents.Open($Docx, $false, $false)
  foreach ($toc in $doc.TablesOfContents) { $toc.Update(); $toc.Range.ParagraphFormat.SpaceBefore = 0; $toc.Range.ParagraphFormat.SpaceAfter = 3; $toc.Range.ParagraphFormat.LineSpacingRule = 0 }
  $doc.Fields.Update() | Out-Null
  $doc.Save()
  $pdf = [System.IO.Path]::ChangeExtension($Docx, '.pdf')
  $doc.ExportAsFixedFormat($pdf, 17, $false, 0, 0, 0, 0, 0, $true, $true, 1)
  Write-Output ("ok -> " + $pdf)
  try { $doc.Close($false) } catch {}
} finally { try { $word.Quit() } catch {} }
