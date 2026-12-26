# Blood syntax highlighting for Tern

Tern plugin (id `blood-syntax`) that highlights [Blood](https://blood-lang.org): `.blood` files, `blood` code blocks in
Markdown and diffs of `.blood` files. It only ships a grammar and runs no code.

## Install

```sh
tern plugin install github.com/kubetz/tern-blood-syntax
```

Or from a checkout, so that edits to the grammar apply as you save:

```sh
tern plugin link /path/to/blood-syntax
```

A Blood grammar in Tern's own syntaxes folder wins over this plugin; remove it if you have one there.

## The grammar

`Blood.sublime-syntax` is converted by hand from the TextMate grammar in
[anomalyco/blood](https://github.com/anomalyco/blood), `editors/textmate/blood.tmLanguage.json`, because Tern reads only
the `.sublime-syntax` format.

Converted from commit `7525e213f5b4160063d015b66b6dfd8abb2e8969`.

## License

MIT, as the original grammar: see [LICENSE](LICENSE).
