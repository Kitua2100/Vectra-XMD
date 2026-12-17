import config from '../config.cjs';

const Callupdate = async (json, sock) => {
   for (const call of json ?? []) {
      if (call?.status !== 'offer' || !config.REJECT_CALL) continue;

      // Reject first: never wait for a WhatsApp message before declining the call.
      try {
         await sock.rejectCall(call.id, call.from);
      } catch (error) {
         console.error('Failed to reject incoming call:', error);
         continue;
      }

      // This notification is best-effort and must not delay the rejection.
      void sock.sendMessage(call.from, {
         text: `*_📞 Auto Reject Call Mode Activated_* \n*_📵 No Calls Allowed_*`,
         mentions: [call.from],
      }).catch((error) => {
         console.error('Failed to send Anti-Call notification:', error);
      });
   }
};

export default Callupdate;
