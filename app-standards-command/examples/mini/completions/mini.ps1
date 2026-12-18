# mini PowerShell completion. Generated from the static command spec; names only.
Register-ArgumentCompleter -CommandName 'mini' -ScriptBlock {
    param($wordToComplete, $commandAst, $cursorPosition)
    if ($null -eq $wordToComplete) { $wordToComplete = '' }
    $path = ''
    $skipNext = $false
    $afterDoubleDash = $false
    $elements = @($commandAst.CommandElements)
    for ($i = 1; $i -lt $elements.Count - 1; $i++) {
        $tok = $elements[$i].Text
        if ($skipNext) {
            $skipNext = $false
            continue
        }
        if ($afterDoubleDash) {
            continue
        }
        if ($tok -eq '--') {
            $afterDoubleDash = $true
            continue
        }
        switch -CaseSensitive ($path + ':' + $tok) {
            ':list' { $path = 'list' }
            ':check' { $path = 'check' }
            ':completions' { $path = 'completions' }
            'list:--limit' { $skipNext = $true }
            default { }
        }
    }
    $candidates = @()
    switch -CaseSensitive $path {
        '' {
            if ($wordToComplete.StartsWith('-')) {
                $candidates = @('-h', '--help')
            } else {
                $candidates = @('list', 'check', 'completions')
            }
        }
        'list' {
            if ($wordToComplete.StartsWith('-')) {
                $candidates = @('--limit', '-h', '--help')
            } else {
                $candidates = @()
            }
        }
        'check' {
            if ($wordToComplete.StartsWith('-')) {
                $candidates = @('-h', '--help')
            } else {
                $candidates = @()
            }
        }
        'completions' {
            if ($wordToComplete.StartsWith('-')) {
                $candidates = @('-h', '--help')
            } else {
                $candidates = @()
            }
        }
    }
    if ($skipNext -or $afterDoubleDash) {
        $candidates = @()
    }
    foreach ($candidate in $candidates) {
        if ($candidate.StartsWith($wordToComplete, [System.StringComparison]::Ordinal)) {
            [System.Management.Automation.CompletionResult]::new($candidate, $candidate, 'ParameterValue', $candidate)
        }
    }
}
