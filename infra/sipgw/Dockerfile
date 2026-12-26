# Registers with the carriers that require it, and passes their calls to LiveKit SIP and back.
# See docs/decisions/0012-registration-gateway.md
FROM alpine:3.25
RUN apk add --no-cache asterisk
COPY asterisk.conf modules.conf logger.conf sorcery.conf pjsip.conf extensions.conf rtp.conf http.conf /etc/asterisk/
COPY start.sh answers.awk /opt/sipgw/
# Settings we leave as they are. Asterisk calls a missing file an error.
RUN cd /etc/asterisk && touch acl.conf ccss.conf cdr.conf cel.conf features.conf indications.conf pjproject.conf stasis.conf udptl.conf websocket_client.conf && chown -R asterisk:asterisk .
USER asterisk
CMD ["sh", "/opt/sipgw/start.sh"]
