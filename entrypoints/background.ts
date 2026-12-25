import { defineBackground } from 'wxt/utils/define-background';
import { registerBackgroundHandlers } from '@/background/message-handler';

export default defineBackground(() => {
  registerBackgroundHandlers();
});
