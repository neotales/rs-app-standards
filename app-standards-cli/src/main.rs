//! `app-standards` CLI: list, check, and render the shared Astra themes.
//!
//!```text
//! app-standards themes list            builtin themes, sorted: id<TAB>mode
//! app-standards themes check [file]    validate built-ins + generated parity, or one theme JSON file
//! app-standards themes css             generated built-in CSS sheet to stdout
//! app-standards themes picker          generated picker metadata JSON to stdout
//! app-standards themes prepaint        generated before-paint startup script to stdout
//!```
//!
//! Exit codes: `0` success, `1` invalid theme/CSS, `2` usage or I/O error.
//! `themes css` writes only CSS to stdout; all diagnostics go to stderr.

use std::env;
use std::ffi::OsString;
use std::io::{self, Write as _};
use std::process::ExitCode;

use app_standards_themes::{
    Theme, builtin_themes, check_builtin_generated_parity, generate_css, generate_picker_json,
    generate_prepaint_js,
};

const USAGE: &str = "\
Usage:
  app-standards themes list
  app-standards themes check [file]
  app-standards themes css
  app-standards themes picker
  app-standards themes prepaint
";

fn main() -> ExitCode {
    ExitCode::from(run(env::args_os().skip(1).collect()))
}

fn run(args: Vec<OsString>) -> u8 {
    let mut strings: Vec<String> = Vec::with_capacity(args.len());
    for arg in &args {
        match arg.to_str() {
            Some(value) => strings.push(value.to_owned()),
            None => {
                eprint!("error: arguments must be valid UTF-8\n{USAGE}");
                return 2;
            }
        }
    }
    let args: Vec<&str> = strings.iter().map(String::as_str).collect();
    match args.as_slice() {
        [] => usage_error(),
        ["-h" | "--help"] | ["themes", "-h" | "--help"] => print_stdout(USAGE),
        ["themes", "list"] => list(),
        ["themes", "check"] => check_builtins(),
        ["themes", "check", file] => check_file(file),
        ["themes", "css"] => css(),
        ["themes", "picker"] => picker(),
        ["themes", "prepaint"] => prepaint(),
        _ => usage_error(),
    }
}

fn usage_error() -> u8 {
    eprint!("error: invalid arguments\n{USAGE}");
    2
}

fn print_stdout(text: &str) -> u8 {
    let stdout = io::stdout();
    let mut lock = stdout.lock();
    match lock.write_all(text.as_bytes()).and_then(|()| lock.flush()) {
        Ok(()) => 0,
        Err(error) => {
            eprintln!("error: cannot write to stdout: {error}");
            2
        }
    }
}

fn list() -> u8 {
    let themes = match builtin_themes() {
        Ok(themes) => themes,
        Err(error) => {
            eprintln!("error: {error}");
            return 1;
        }
    };
    let mut out = String::new();
    for theme in &themes {
        out.push_str(theme.id().as_str());
        out.push('\t');
        out.push_str(theme.mode().as_str());
        out.push('\n');
    }
    print_stdout(&out)
}

fn check_builtins() -> u8 {
    let themes = match builtin_themes() {
        Ok(themes) => themes,
        Err(error) => {
            eprintln!("error: {error}");
            return 1;
        }
    };
    if let Err(error) = check_builtin_generated_parity() {
        eprintln!("error: {error}");
        return 1;
    }
    print_stdout(&format!(
        "ok: {} builtin themes valid, generated parity ok\n",
        themes.len()
    ))
}

fn check_file(file: &str) -> u8 {
    let source = match std::fs::read_to_string(file) {
        Ok(source) => source,
        Err(error) => {
            eprintln!("error: cannot read '{}': {error}", sanitize(file));
            return 2;
        }
    };
    match Theme::from_json_str(&source) {
        Ok(theme) => print_stdout(&format!("ok: {} {}\n", theme.id(), theme.mode())),
        Err(error) => {
            eprintln!("error: {error}");
            1
        }
    }
}

fn css() -> u8 {
    let themes = match builtin_themes() {
        Ok(themes) => themes,
        Err(error) => {
            eprintln!("error: {error}");
            return 1;
        }
    };
    match generate_css(&themes) {
        Ok(sheet) => print_stdout(&sheet),
        Err(error) => {
            eprintln!("error: {error}");
            1
        }
    }
}

fn picker() -> u8 {
    let themes = match builtin_themes() {
        Ok(themes) => themes,
        Err(error) => {
            eprintln!("error: {error}");
            return 1;
        }
    };
    match generate_picker_json(&themes) {
        Ok(document) => print_stdout(&document),
        Err(error) => {
            eprintln!("error: {error}");
            1
        }
    }
}

fn prepaint() -> u8 {
    let themes = match builtin_themes() {
        Ok(themes) => themes,
        Err(error) => {
            eprintln!("error: {error}");
            return 1;
        }
    };
    match generate_prepaint_js(&themes) {
        Ok(script) => print_stdout(&script),
        Err(error) => {
            eprintln!("error: {error}");
            1
        }
    }
}

fn sanitize(value: &str) -> String {
    value
        .chars()
        .map(|c| if c.is_control() { '?' } else { c })
        .take(200)
        .collect()
}
