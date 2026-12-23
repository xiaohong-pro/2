const ROUTES = new Set(['login', 'home', 'feed', 'rankings', 'account']);
let listener = () => {};

export function parseRoute() {
  const raw = window.location.hash.replace(/^#/, '') || 'home';
  const queryIndex = raw.indexOf('?');
  const candidate = (queryIndex >= 0 ? raw.slice(0, queryIndex) : raw).replace(/^\//, '');
  const name = ROUTES.has(candidate) ? candidate : 'home';
  const query = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';
  return { name, params: new URLSearchParams(query), hash: `#${raw}` };
}

export function routeHash(name, params = {}) {
  const search = params instanceof URLSearchParams ? new URLSearchParams(params) : new URLSearchParams();
  if (!(params instanceof URLSearchParams)) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
    }
  }
  const query = search.toString();
  return `#${name}${query ? `?${query}` : ''}`;
}

export function navigate(name, params = {}, { replace = false } = {}) {
  const hash = routeHash(name, params);
  if (window.location.hash === hash) {
    listener(parseRoute());
    return;
  }
  if (replace) {
    history.replaceState(null, '', hash);
    listener(parseRoute());
  } else {
    window.location.hash = hash;
  }
}

export function updateParams(route, updates, options = {}) {
  const params = new URLSearchParams(route.params);
  for (const [key, value] of Object.entries(updates)) {
    if (value === '' || value === null || value === undefined) params.delete(key);
    else params.set(key, String(value));
  }
  navigate(route.name, params, options);
}

export function startRouter(onRoute) {
  listener = onRoute;
  window.addEventListener('hashchange', () => listener(parseRoute()));
  listener(parseRoute());
}
