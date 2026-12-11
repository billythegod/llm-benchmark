function matchSegments(pattern, parts) {
  if (pattern.length !== parts.length) return null;
  const params = {};
  for (let i = 0; i < pattern.length; i += 1) {
    const segment = pattern[i];
    if (segment.startsWith(':')) {
      try {
        params[segment.slice(1)] = decodeURIComponent(parts[i]);
      } catch {
        return null;
      }
    } else if (segment !== parts[i]) {
      return null;
    }
  }
  return params;
}

/** Minimal router: static segments and ":name" parameters. */
export function createRouter(routes) {
  const compiled = routes.map((def) => ({ ...def, segments: def.path.split('/').filter(Boolean) }));

  return {
    match(method, pathname) {
      const parts = pathname.split('/').filter(Boolean);
      let pathFound = false;
      for (const def of compiled) {
        const params = matchSegments(def.segments, parts);
        if (!params) continue;
        pathFound = true;
        if (def.method === method) return { route: def, params, pathFound };
      }
      return { route: null, params: {}, pathFound };
    },
  };
}
