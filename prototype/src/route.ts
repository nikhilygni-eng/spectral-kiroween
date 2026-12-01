// V6 hash routes (authored by Claude). Pure so it can be unit-tested.
//   #/ or anything unknown → landing · #/workspace → workspace · #/workspace/sample/<key> → that sample
export type Route = { view: "landing" } | { view: "workspace"; sample?: string };
export function parseRoute(hash: string): Route {
  const m = /^#\/workspace(?:\/sample\/([A-Za-z0-9_-]+))?\/?$/.exec(hash);
  return m ? { view: "workspace", sample: m[1] } : { view: "landing" };
}
