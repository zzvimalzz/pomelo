# SPDX-License-Identifier: AGPL-3.0-or-later
# Prints a DOCX to PDF with Microsoft Word, for test/fidelity/run.js --word, and measures it there: the text of its tables, the row on
# which each one breaks over a page, and the pages that one more sentence adds. It starts a Word of its own, tells the caller its
# process id on the first line, and closes only that one. The measures are one line of JSON after WORD.
param([Parameter(Mandatory)][string]$Docx, [Parameter(Mandatory)][string]$Pdf)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false

function Fail($message) { [Console]::Error.WriteLine($message); exit 1 }

# The range is cut to its start first: Word answers for the end of a range, and a cell ends where the next one starts.
function Get-StartPage($range) { $range.Collapse(1); $range.Information(3) }

# The last row on each page the table runs over, except its last page.
function Get-PageBreak($table) {
  $end = $table.Range
  $end.Collapse(0)
  if ((Get-StartPage $table.Range) -eq $end.Information(3)) { return }
  $page = 0
  $index = 0
  $row = @()
  foreach ($cell in $table.Range.Cells) {
    if ($cell.RowIndex -ne $index) {
      $now = Get-StartPage $cell.Range
      if ($page -and $now -gt $page) { @{ page = $page; row = ($row | ForEach-Object { $_.Range.Text }) -join ' ' } }
      $page = $now
      $index = $cell.RowIndex
      $row = @()
    }
    $row += $cell
  }
}

# The pages the document grows by when a sentence is typed into its first paragraph of body text; null when it has none.
function Get-TypingGrowth($doc) {
  foreach ($paragraph in $doc.Paragraphs) {
    $range = $paragraph.Range
    if ($range.Text.Length -lt 80 -or $paragraph.OutlineLevel -ne 10 -or $range.Information(12)) { continue }
    $before = $doc.ComputeStatistics(2)
    $range.InsertBefore('This sentence of twenty-five words is typed into the first paragraph of the body to see how far the rest of the document moves down after it. ')
    $doc.Repaginate()
    return $doc.ComputeStatistics(2) - $before
  }
}

# Runs side by side start their Words in turn, or neither could tell which process is its own.
$turn = New-Object Threading.Mutex $false, 'PomeloWordPrint'
[void]$turn.WaitOne()
$before = @(Get-Process WINWORD -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$word = New-Object -ComObject Word.Application
$mine = @(Get-Process WINWORD -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Id })
$turn.ReleaseMutex()
# A Word that was already running can be handed out instead of a new one. Quitting it would close the user's documents.
if ($mine.Count -ne 1) {
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
  Fail 'Word did not start a process of its own, so it was left alone.'
}
Write-Output "WORD_PID $($mine[0].Id)"

try {
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $word.AutomationSecurity = 3
  if ($word.Documents.Count -ne 0) { Fail 'Word started with documents open.' }
  $doc = $word.Documents.Open($Docx, $false, $true, $false)
  $doc.ExportAsFixedFormat($Pdf, 17)
  $tables = @(foreach ($table in $doc.Tables) { @{ text = $table.Range.Text; breaks = @(Get-PageBreak $table) } })
  $measures = @{ tables = $tables; typing = Get-TypingGrowth $doc }
  Write-Output "WORD $(ConvertTo-Json $measures -Depth 5 -Compress)"
  $doc.Close(0)
  Write-Output 'OK'
} catch {
  Fail $_.Exception.Message
} finally {
  try { $word.Quit(0) } catch { }
  if (-not $mine[0].WaitForExit(10000)) { Stop-Process -Id $mine[0].Id -Force }
}
