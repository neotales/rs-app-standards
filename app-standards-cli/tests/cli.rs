use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use app_standards_themes::{
    builtin_themes, generate_css, generate_picker_json, generate_prepaint_js,
};

fn run(args: &[&str], cwd: &Path) -> Output {
    Command::new(env!("CARGO_BIN_EXE_app-standards"))
        .args(args)
        .current_dir(cwd)
        .output()
        .expect("binary runs")
}

fn stdout(output: &Output) -> String {
    String::from_utf8(output.stdout.clone()).expect("stdout is UTF-8")
}

fn stderr(output: &Output) -> String {
    String::from_utf8(output.stderr.clone()).expect("stderr is UTF-8")
}

fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "app-standards-cli-test-{}-{name}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn workspace_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("package lives in the workspace root")
        .to_path_buf()
}

#[test]
fn list_is_sorted_id_tab_mode() {
    let cwd = workspace_dir();
    let output = run(&["themes", "list"], &cwd);
    assert_eq!(output.status.code(), Some(0), "{}", stderr(&output));
    assert_eq!(stderr(&output), "");
    assert_eq!(
        stdout(&output),
        "alabaster-amethyst\tlight\n\
         alabaster-cobalt\tlight\n\
         alabaster-creme\tlight\n\
         alabaster-silver\tlight\n\
         high-contrast-dark\tdark\n\
         high-contrast-light\tlight\n\
         jade-citadel\tdark\n\
         jade-scroll\tlight\n\
         midnight-cobalt\tdark\n\
         obsidian-amethyst\tdark\n\
         obsidian-silver\tdark\n\
         obsidian-slate\tdark\n\
         osaka-jade\tdark\n\
         shades-of-jade\tdark\n"
    );
}

#[test]
fn check_without_file_validates_builtins_and_css_parity() {
    let cwd = workspace_dir();
    let output = run(&["themes", "check"], &cwd);
    assert_eq!(output.status.code(), Some(0), "{}", stderr(&output));
    assert_eq!(stderr(&output), "");
    assert_eq!(
        stdout(&output),
        "ok: 14 builtin themes valid, generated parity ok\n"
    );
}

#[test]
fn css_is_generated_sheet_on_stdout_only() {
    let cwd = workspace_dir();
    let output = run(&["themes", "css"], &cwd);
    assert_eq!(output.status.code(), Some(0), "{}", stderr(&output));
    assert_eq!(stderr(&output), "");
    let expected = generate_css(&builtin_themes().expect("built-ins")).expect("css");
    assert_eq!(stdout(&output), expected);
    let snapshot = fs::read_to_string(cwd.join("app-standards-themes/src/builtins/generated.css"))
        .expect("snapshot reads");
    assert_eq!(stdout(&output), snapshot);
    let sheet = stdout(&output);
    assert!(sheet.contains(":root[data-vael-theme=\"obsidian-amethyst\"][data-theme=\"dark\"]"));
    assert!(sheet.contains("@media (prefers-color-scheme: light)"));
    assert!(!sheet.contains("data-vael-theme=\"system\""));
}

#[test]
fn picker_and_prepaint_are_generated_documents_on_stdout_only() {
    let cwd = workspace_dir();
    let themes = builtin_themes().expect("built-ins");

    let picker = run(&["themes", "picker"], &cwd);
    assert_eq!(picker.status.code(), Some(0), "{}", stderr(&picker));
    assert_eq!(stderr(&picker), "");
    assert_eq!(
        stdout(&picker),
        generate_picker_json(&themes).expect("picker")
    );
    let picker_snapshot =
        fs::read_to_string(cwd.join("app-standards-themes/src/builtins/picker.json"))
            .expect("picker snapshot reads");
    assert_eq!(stdout(&picker), picker_snapshot);
    assert!(stdout(&picker).contains("\"id\": \"shades-of-jade\""));
    assert!(stdout(&picker).contains("\"label\": \"VaelJS\""));

    let prepaint = run(&["themes", "prepaint"], &cwd);
    assert_eq!(prepaint.status.code(), Some(0), "{}", stderr(&prepaint));
    assert_eq!(stderr(&prepaint), "");
    assert_eq!(
        stdout(&prepaint),
        generate_prepaint_js(&themes).expect("prepaint")
    );
    let prepaint_snapshot =
        fs::read_to_string(cwd.join("app-standards-themes/src/builtins/prepaint.js"))
            .expect("prepaint snapshot reads");
    assert_eq!(stdout(&prepaint), prepaint_snapshot);
    assert!(stdout(&prepaint).contains("\"jade-scroll\": \"light\""));
    assert!(!stdout(&prepaint).contains("data-vael-theme=\"system\""));
}

#[test]
fn check_file_is_read_only_and_reports_the_theme() {
    let dir = temp_dir("valid");
    let theme = builtin_themes()
        .expect("built-ins")
        .into_iter()
        .find(|theme| theme.id().as_str() == "obsidian-amethyst")
        .expect("dark built-in");
    let source = theme.to_json_string();
    fs::write(dir.join("theme.json"), &source).expect("write theme");

    let output = run(&["themes", "check", "theme.json"], &dir);
    assert_eq!(output.status.code(), Some(0), "{}", stderr(&output));
    assert_eq!(stdout(&output), "ok: obsidian-amethyst dark\n");
    assert_eq!(stderr(&output), "");
    assert_eq!(
        fs::read_to_string(dir.join("theme.json")).expect("theme reads back"),
        source,
        "check must not modify the file"
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn check_file_invalid_is_exit_1_on_stderr() {
    let dir = temp_dir("invalid");
    let theme = builtin_themes()
        .expect("built-ins")
        .into_iter()
        .next()
        .expect("a built-in");
    let source = theme.to_json_string().replace("\"#D97706\"", "\"#00FFFF\"");
    fs::write(dir.join("theme.json"), &source).expect("write theme");

    let output = run(&["themes", "check", "theme.json"], &dir);
    assert_eq!(output.status.code(), Some(1));
    assert_eq!(stdout(&output), "");
    let diagnostics = stderr(&output);
    assert!(diagnostics.contains("banned"), "{diagnostics}");
    assert!(diagnostics.contains("--vael-chart-1"), "{diagnostics}");

    let malformed = dir.join("broken.json");
    fs::write(&malformed, "{ nope").expect("write broken theme");
    let output = run(&["themes", "check", "broken.json"], &dir);
    assert_eq!(output.status.code(), Some(1));
    assert_eq!(stdout(&output), "");
    assert!(
        stderr(&output).contains("invalid theme JSON"),
        "{}",
        stderr(&output)
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn usage_and_io_errors_are_exit_2() {
    let dir = temp_dir("usage");
    for args in [
        Vec::new(),
        vec!["bogus"],
        vec!["themes"],
        vec!["themes", "bogus"],
        vec!["themes", "list", "extra"],
        vec!["themes", "css", "extra"],
        vec!["themes", "picker", "extra"],
        vec!["themes", "prepaint", "extra"],
        vec!["themes", "check", "a.json", "b.json"],
    ] {
        let output = run(&args, &dir);
        assert_eq!(output.status.code(), Some(2), "{args:?}");
        assert_eq!(stdout(&output), "", "{args:?}");
        assert!(
            stderr(&output).contains("Usage:"),
            "{args:?}: {}",
            stderr(&output)
        );
    }

    let output = run(&["themes", "check", "missing.json"], &dir);
    assert_eq!(output.status.code(), Some(2));
    assert_eq!(stdout(&output), "");
    assert!(
        stderr(&output).contains("cannot read"),
        "{}",
        stderr(&output)
    );
    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn help_is_exit_0_on_stdout() {
    let cwd = workspace_dir();
    let help_args: Vec<Vec<&str>> = vec![vec!["--help"], vec!["-h"], vec!["themes", "--help"]];
    for args in help_args {
        let output = run(&args, &cwd);
        assert_eq!(output.status.code(), Some(0), "{args:?}");
        assert!(stdout(&output).contains("Usage:"), "{args:?}");
        assert_eq!(stderr(&output), "");
    }
}
