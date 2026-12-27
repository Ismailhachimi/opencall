# Publishing a version

1. In `CHANGELOG.md`, rename `## Unreleased` to `## 0.3.0, 2027-01-31`. What people must know before updating comes first.
2. Write the same number in every `package.json`: `grep -rl '"version": "0.2.2"' --include=package.json --exclude-dir=node_modules .`
3. `pnpm audit`, `make check`, `make e2e-slow`: the end-to-end tests with services as slow as on GitHub, which shows what a fast computer hides. Take the pictures again if screens changed: `make screenshots`.
4. Push to `next`. GitHub runs the same checks: both must be green, `main` refuses anything else.
5. Move `main` forward, then name the version:

```bash
git push origin next:main
git tag -a v0.3.0 -m "OpenCall 0.3.0" && git push origin v0.3.0
```

The tag starts `.github/workflows/release.yml`, which writes the release with the words of the changelog. It refuses a tag that is not on `main`, or that differs from `package.json`. To read the words first: `./scripts/release-notes.sh v0.3.0`.

A published tag never moves. If something is wrong, publish the next number.
