#compdef mini
_mini() {
    local cur
    cur="${words[CURRENT]}"
    local path=""
    local skip_next=0 after_double_dash=0
    local tok
    local i
    for ((i = 2; i < CURRENT; i++)); do
        tok="${words[i]}"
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
            (*) ;;
        esac
    done
    local -a candidates=()
    case "$path" in
        '') if [[ "$cur" == -* ]]; then candidates=(-h --help); else candidates=(list check completions); fi ;;
        'list') if [[ "$cur" == -* ]]; then candidates=(--limit -h --help); else candidates=(); fi ;;
        'check') if [[ "$cur" == -* ]]; then candidates=(-h --help); else candidates=(); fi ;;
        'completions') if [[ "$cur" == -* ]]; then candidates=(-h --help); else candidates=(); fi ;;
    esac
    if (( skip_next || after_double_dash )); then
        candidates=()
    fi
    if (( ${#candidates[@]} )); then
        compadd -- "${candidates[@]}"
    fi
}
if (( ${+functions[compdef]} )); then
    compdef _mini mini
fi
