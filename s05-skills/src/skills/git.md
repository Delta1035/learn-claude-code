# Git Operations

Guidelines for working with Git repositories.

## Commit Messages

- Use imperative mood ("Add feature" not "Added feature")
- First line is summary (50 chars)
- Blank line, then detailed description if needed

## Branching

- main: production ready code
- feature/*: new features
- fix/*: bug fixes

## Common Commands

```bash
# Check status
git status

# Stage and commit
git add -p
git commit -m "message"

# Push and create PR
git push -u origin feature/branch
```
