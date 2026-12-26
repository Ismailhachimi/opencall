import { expect, it } from 'vitest';
import { answerVariable, parseRegistrations } from './sip-gateway.js';

it('reads the registrations among the other answers of the gateway', () => {
  const answer = [
    'Asterisk Call Manager/11.0.0\r\nResponse: Success\r\nMessage: Authentication accepted',
    'Response: Success\r\nEventList: start',
    'Event: OutboundRegistrationDetail\r\nObjectName: c1\r\nClientUri: sip:me@carrier.test\r\nStatus: Registered',
    'Event: AuthDetail\r\nObjectName: c1\r\nStatus: x',
    'Event: OutboundRegistrationDetail\r\nObjectName: c2\r\nClientUri: sip:you@carrier.test\r\nStatus: Rejected',
    'Event: OutboundRegistrationDetailComplete\r\nEventList: Complete',
    'Response: Goodbye\r\nMessage: Thanks for all the fish.\r\n\r\n',
  ].join('\r\n\r\n');
  expect(parseRegistrations(answer)).toEqual([
    { id: 'c1', clientUri: 'sip:me@carrier.test', status: 'Registered' },
    { id: 'c2', clientUri: 'sip:you@carrier.test', status: 'Rejected' },
  ]);
});
it('names the last refusal as infra/sipgw/answers.awk does', () => {
  expect(answerVariable('sip:0033199001001@sip.carrier.test')).toBe('ANSWER_0033199001001_sip_carrier_test');
});
