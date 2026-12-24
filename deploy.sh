#!/bin/bash
# Creates public repo dbz-scouter and enables GitHub Pages.
set -e
cd /workspace/dbz-scouter
U=$(gh api user -q .login)
gh repo create dbz-scouter --public --source=. --remote=origin --push
gh api -X POST "repos/$U/dbz-scouter/pages" -f "source[branch]=main" -f "source[path]=/" || true
echo "https://$U.github.io/dbz-scouter/"
