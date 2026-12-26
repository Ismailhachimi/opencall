# Fake phone carrier: lets every call scenario run without a Twilio account.
FROM alpine:3.25
RUN apk add --no-cache asterisk asterisk-sample-config sox
COPY asterisk.conf pjsip.conf extensions.conf rtp.conf ari.conf http.conf /etc/asterisk/
RUN mkdir -p /recordings && chown -R asterisk:asterisk /recordings
CMD ["asterisk", "-f", "-U", "asterisk", "-vvv"]
