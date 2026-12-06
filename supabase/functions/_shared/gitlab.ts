// gitlab.com API reads. Self-hosted GitLab instances are not supported.
import { HttpError } from "./util.ts";

export async function gl(path: string) {
  const token = Deno.env.get("GITLAB_TOKEN");
  const r = await fetch(`https://gitlab.com/api/v4${path}`, { headers: token ? { "PRIVATE-TOKEN": token } : {} });
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(502, `GitLab answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

// lines added + removed, counted from the unified diffs
export function diffLines(diffs: { diff: string }[]) {
  let n = 0;
  for (const d of diffs) for (const line of d.diff.split("\n")) if (/^[+-]/.test(line) && !/^(\+\+\+|---)/.test(line)) n++;
  return n;
}
