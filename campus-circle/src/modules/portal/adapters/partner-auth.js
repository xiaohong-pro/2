import { canManagePartner } from '../policies/permissions.js';
import { authenticate } from '../services/sessions.js';

export class PartnerAuthAdapter {
  static principal(req) {
    const auth = authenticate(req, { touch: false });
    if (!auth) return { kind: 'anonymous', user: null };
    return {
      kind: canManagePartner(auth.user) ? 'manager' : 'forbidden',
      user: auth.user,
      session: auth.session,
      cookies: auth.cookies
    };
  }

  static canManage(req) {
    return this.principal(req).kind === 'manager';
  }
}
