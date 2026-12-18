# mini fish completion. Generated from the static command spec; names only.
function __mini_completion_path_is
    set -l tokens (commandline -opc)
    set -l current_token (commandline --current-token)
    set -l last_index (count $tokens)
    if test $last_index -gt 1
        if test "$tokens[$last_index]" = "$current_token"
            set last_index (math $last_index - 1)
        end
    end
    set -l path ""
    set -l skip_next 0
    set -l after_double_dash 0
    set -l i 2
    while test $i -le $last_index
        set -l tok $tokens[$i]
        if test $skip_next -eq 1
            set skip_next 0
        else if test $after_double_dash -eq 1
            true
        else if test "$tok" = "--"
            set after_double_dash 1
        else
            switch "$path:$tok"
                case ':list'
                    set path 'list'
                case ':check'
                    set path 'check'
                case ':completions'
                    set path 'completions'
                case 'list:--limit'
                    set skip_next 1
                case '*'
                    true
            end
        end
        set i (math $i + 1)
    end
    if test $skip_next -eq 1
        return 1
    end
    if test $after_double_dash -eq 1
        return 1
    end
    test "$path" = "$argv[1]"
end
complete -c 'mini' -f -n '__mini_completion_path_is \'\'' -a 'list'
complete -c 'mini' -f -n '__mini_completion_path_is \'\'' -a 'check'
complete -c 'mini' -f -n '__mini_completion_path_is \'\'' -a 'completions'
complete -c 'mini' -f -n '__mini_completion_path_is \'\'' -s h -l help
complete -c 'mini' -f -n '__mini_completion_path_is \'list\'' -l limit -r
complete -c 'mini' -f -n '__mini_completion_path_is \'list\'' -s h -l help
complete -c 'mini' -f -n '__mini_completion_path_is \'check\'' -s h -l help
complete -c 'mini' -f -n '__mini_completion_path_is \'completions\'' -s h -l help
