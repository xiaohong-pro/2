import { sendResult } from './http.js';
import { home } from '../services/home.js';

export async function homeController(context) {
  sendResult(context.res, context, await home(context));
}
