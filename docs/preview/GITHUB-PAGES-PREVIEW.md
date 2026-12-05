# GitHub Pages preview

This project can be previewed without Vercel using GitHub Pages.

## One-time repository setting

In the GitHub repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. No custom domain or secret is required.

## Preview deployment

Every push to `ui/real-pages-v1` builds the Vite app and deploys a static preview. The workflow is **GitHub Pages Preview** under the Actions tab. When it succeeds, open the deployment URL shown in the workflow run or in the `github-pages` environment.

The expected project-site URL is:

`https://talal-mbt.github.io/Elrazi-E-Exam/`

The app's student, admin and exam preview surfaces are available with query parameters:

- `?view=student`
- `?view=admin`
- `?view=exam`

All data shown in these preview surfaces is synthetic demo data. This static preview does not connect to the production API and must not be used for real exams or student records.

Vercel and the production branch are not changed by this workflow.
