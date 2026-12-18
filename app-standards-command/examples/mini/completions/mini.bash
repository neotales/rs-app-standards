# mini bash completion. Generated from the static command spec; names only.
_mini() {
    local cur
    cur="${COMP_WORDS[COMP_CWORD]}"
    local path="" tok
    local skip_next=0 after_double_dash=0
    local i
    for ((i = 1; i < COMP_CWORD; i++)); do
        tok="${COMP_WORDS[i]}"
        if (( skip_next )); then
            skip_next=0
            continue
        fi
        if (( after_double_dash )); then
            continue
        fi
        if [[ "$tok" == "--" ]]; then
            after_double_dash=1
            continue
        fi
        case "$path:$tok" in
            ':list') path='list' ;;
            ':check') path='check' ;;
            ':completions') path='completions' ;;
            'list:--limit') skip_next=1 ;;
            *) ;;
        esac
    done
    local candidates=""
    case "$path" in
        '') if [[ "$cur" == -* ]]; then candidates='-h --help'; else candidates='list check completions'; fi ;;
        'list') if [[ "$cur" == -* ]]; then candidates='--limit -h --help'; else candidates=''; fi ;;
        'check') if [[ "$cur" == -* ]]; then candidates='-h --help'; else candidates=''; fi ;;
        'completions') if [[ "$cur" == -* ]]; then candidates='-h --help'; else candidates=''; fi ;;
    esac
    if (( skip_next || after_double_dash )); then
        candidates=""
    fi
    COMPREPLY=()
    if [[ -n "$candidates" ]]; then
        COMPREPLY=( $(compgen -W "$candidates" -- "$cur") )
    fi
}
complete -F _mini mini
