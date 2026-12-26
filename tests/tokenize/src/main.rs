//! Prints the scopes syntect gives each line of the files named on standard input, as
//! `start:end:scopes` runs in bytes, joined by `|`. The grammar is loaded as Tern loads it.

use std::io::{BufWriter, Read, Write};

use syntect::parsing::{ParseState, ScopeStack, SyntaxDefinition, SyntaxSetBuilder};

fn main() -> Result<(), Box<dyn std::error::Error>> {
	let grammar = std::env::args().nth(1).ok_or("usage: tokenize GRAMMAR < FILES")?;
	let source = std::fs::read_to_string(grammar)?;
	let mut builder = SyntaxSetBuilder::new();
	builder.add(SyntaxDefinition::load_from_str(&source, true, Some("Blood"))?);
	let set = builder.build();
	let unlinked = set.find_unlinked_contexts();
	if !unlinked.is_empty() {
		return Err(format!("unknown contexts: {unlinked:?}").into());
	}
	let syntax = set.find_syntax_by_extension("blood").ok_or("the grammar does not list the blood extension")?;

	let mut files = String::new();
	std::io::stdin().read_to_string(&mut files)?;
	let mut out = BufWriter::new(std::io::stdout().lock());
	for file in files.lines() {
		let bytes = std::fs::read(file)?;
		let text = String::from_utf8_lossy(&bytes);
		let mut state = ParseState::new(syntax);
		let mut stack = ScopeStack::new();
		for line in text.split_inclusive('\n') {
			let end = line.strip_suffix('\n').unwrap_or(line).len();
			let mut at = 0;
			let mut separator = "";
			let mut print = |from: usize, to: usize, stack: &ScopeStack| -> std::io::Result<()> {
				let to = to.min(end);
				if from < to {
					write!(out, "{separator}{from}:{to}:")?;
					separator = "|";
					for (i, scope) in stack.as_slice().iter().enumerate() {
						write!(out, "{}{}", if i == 0 { "" } else { " " }, scope.build_string())?;
					}
				}
				Ok(())
			};
			for (position, operation) in state.parse_line(line, &set)? {
				print(at, position, &stack)?;
				at = at.max(position);
				stack.apply(&operation)?;
			}
			print(at, line.len(), &stack)?;
			writeln!(out)?;
		}
	}
	out.flush()?;
	Ok(())
}
