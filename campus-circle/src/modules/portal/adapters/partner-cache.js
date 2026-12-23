import { invalidateRankings as invalidateLegacyRankings } from '../../../rankings.js';
import { invalidatePortalRankings } from '../services/rankings.js';

export class PartnerCacheAdapter {
  static invalidateRankings() {
    invalidateLegacyRankings();
    invalidatePortalRankings();
  }
}
