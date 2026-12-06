// GitHub: plain REST reads with a token, and the AWoC GitHub App for Track A.
import { App } from "npm:@octokit/app@15";
import { env, HttpError } from "./util.ts";

export async function gh(path: string, token = Deno.env.get("GITHUB_TOKEN")) {
  const r = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "awoc-tracker",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(502, `GitHub answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

let app: App | null = null;
export function ghApp(): App {
  if (!app) {
    app = new App({
      appId: env("GITHUB_APP_ID"),
      privateKey: env("GITHUB_APP_PRIVATE_KEY").replace(/\\n/g, "\n"),
      webhooks: { secret: env("GITHUB_WEBHOOK_SECRET") },
    });
  }
  return app;
}

// issues a PR closes: GitHub's own link first, then "Closes #12" in the body
export async function closingIssues(octokit: any, owner: string, repo: string, number: number, body: string | null) {
  try {
    const q: any = await octokit.graphql(
      `query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){
         closingIssuesReferences(first:5){nodes{number url repository{nameWithOwner} labels(first:20){nodes{name}}}}}}}`,
      { o: owner, r: repo, n: number },
    );
    const nodes = q.repository.pullRequest.closingIssuesReferences.nodes as any[];
    if (nodes.length) {
      return nodes.map((n) => ({ number: n.number, url: n.url, repo: n.repository.nameWithOwner.toLowerCase(),
        labels: n.labels.nodes.map((l: any) => l.name.toLowerCase()) }));
    }
  } catch (e) { console.error("closingIssuesReferences failed", e); }
  const nums = [...(body ?? "").matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)/gi)].map((m) => Number(m[1]));
  const out = [];
  for (const n of [...new Set(nums)]) {
    const { data } = await octokit.request("GET /repos/{owner}/{repo}/issues/{issue_number}", { owner, repo, issue_number: n });
    if (!data.pull_request) {
      out.push({ number: n, url: data.html_url, repo: `${owner}/${repo}`.toLowerCase(),
        labels: data.labels.map((l: any) => (typeof l === "string" ? l : l.name).toLowerCase()) });
    }
  }
  return out;
}
