import { randomUUID } from 'node:crypto';
import { PortalError } from './errors.js';
import { applySecurityHeaders, sendError, verifyOrigin } from './controllers/http.js';
import { authenticate, verifyCsrf } from './services/sessions.js';
import { audit } from './services/audit.js';
import { cancelDeletionController, deletionController, loginController, logoutController, passwordController, revokeSessionController, sessionController, sessionsController } from './controllers/auth.js';
import { commentsController, createCommentController, createPostController, deletePostController, editPostController, getPostController, likeController, listPostsController, reportController, shareController } from './controllers/posts.js';
import { homeController } from './controllers/home.js';
import { rankingsController, topicPostsController } from './controllers/rankings.js';

const routes = [
  ['POST', /^\/api\/portal\/auth\/login$/, loginController, { public: true }],
  ['GET', /^\/api\/portal\/auth\/session$/, sessionController, { allowPending: true, allowPasswordChange: true }],
  ['POST', /^\/api\/portal\/auth\/logout$/, logoutController, { allowPending: true, allowPasswordChange: true }],
  ['POST', /^\/api\/portal\/auth\/password$/, passwordController, { allowPasswordChange: true }],
  ['GET', /^\/api\/portal\/auth\/sessions$/, sessionsController, {}],
  ['DELETE', /^\/api\/portal\/auth\/sessions\/(?<id>[^/]+)$/, revokeSessionController, {}],
  ['POST', /^\/api\/portal\/account\/deletion$/, deletionController, {}],
  ['DELETE', /^\/api\/portal\/account\/deletion$/, cancelDeletionController, { allowPending: true }],
  ['GET', /^\/api\/portal\/home$/, homeController, {}],
  ['GET', /^\/api\/portal\/posts$/, listPostsController, {}],
  ['POST', /^\/api\/portal\/posts$/, createPostController, {}],
  ['GET', /^\/api\/portal\/posts\/(?<id>\d+)$/, getPostController, {}],
  ['PATCH', /^\/api\/portal\/posts\/(?<id>\d+)$/, editPostController, {}],
  ['DELETE', /^\/api\/portal\/posts\/(?<id>\d+)$/, deletePostController, {}],
  ['PUT', /^\/api\/portal\/posts\/(?<id>\d+)\/like$/, (context) => likeController(context, true), {}],
  ['DELETE', /^\/api\/portal\/posts\/(?<id>\d+)\/like$/, (context) => likeController(context, false), {}],
  ['GET', /^\/api\/portal\/posts\/(?<id>\d+)\/comments$/, commentsController, {}],
  ['POST', /^\/api\/portal\/posts\/(?<id>\d+)\/comments$/, createCommentController, {}],
  ['POST', /^\/api\/portal\/posts\/(?<id>\d+)\/share$/, shareController, {}],
  ['POST', /^\/api\/portal\/reports$/, reportController, {}],
  ['GET', /^\/api\/portal\/rankings$/, rankingsController, {}],
  ['GET', /^\/api\/portal\/topics\/(?<word>[^/]+)\/posts$/, topicPostsController, {}]
];

function findRoute(method, path) {
  for (const [routeMethod, pattern, handler, options] of routes) {
    if (routeMethod !== method) continue;
    const match = pattern.exec(path);
    if (match) return { handler, options, params: match.groups || {} };
  }
  return null;
}

export async function handlePortalApi(req, res, url) {
  const context = { req, res, url, path: url.pathname, requestId: `req_${randomUUID()}`, params: {}, user: null, auth: null };
  applySecurityHeaders(res);
  res.setHeader('X-Request-Id', context.requestId);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    const route = findRoute(req.method, url.pathname);
    if (!route) throw new PortalError(404, 'NOT_FOUND', '接口不存在');
    context.params = route.params;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) verifyOrigin(req);
    if (!route.options.public) {
      const auth = authenticate(req);
      if (!auth) throw new PortalError(401, 'AUTH_REQUIRED', '请先登录');
      context.auth = auth;
      context.user = auth.user;
      if (context.user.status === 'deletion_pending' && !route.options.allowPending) {
        throw new PortalError(403, 'ACCOUNT_DELETION_PENDING', '注销冷静期内仅可查看状态、撤销注销或退出');
      }
      if (context.user.mustChangePassword && !route.options.allowPasswordChange) {
        throw new PortalError(403, 'PASSWORD_CHANGE_REQUIRED', '首次登录或密码过期后必须先修改密码');
      }
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !verifyCsrf(req, auth)) {
        throw new PortalError(403, 'CSRF_REJECTED', 'CSRF 令牌校验失败');
      }
    }
    await route.handler(context);
    if (!res.writableEnded) throw new PortalError(500, 'EMPTY_RESPONSE', '接口未产生响应');
  } catch (error) {
    if (context.user && error instanceof PortalError && error.status === 403) {
      audit(context, 'access.denied', { result: 'denied', metadata: { code: error.code, path: url.pathname } });
    }
    if (!(error instanceof PortalError)) console.error('[portal]', context.requestId, error);
    sendError(res, context, error);
  }
}
