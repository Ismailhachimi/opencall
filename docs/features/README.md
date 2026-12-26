# Features, compared with Aircall

**Tested** means an end-to-end test makes real SIP calls and checks it (`tests/e2e`).

| Feature                                                     | OpenCall V1    | Tested         |
| ----------------------------------------------------------- | -------------- | -------------- |
| Calls in the browser, in and out                            | yes            | yes            |
| Shared numbers, everyone rings or one by one                | yes            | yes            |
| Waiting with music when everyone is busy                    | yes            | yes            |
| Opening hours, with a message when closed                   | yes            | yes            |
| Phone menu ("press 1")                                      | one level      | yes            |
| Voicemail                                                   | yes            | yes            |
| Hold, mute                                                  | yes            | yes            |
| Transfer, with or without talking first                     | to a colleague | yes            |
| Call recording: told first, by hand, a share or all calls   | yes            | yes            |
| Pause, refuse, never record a person or a number            | yes            | yes            |
| Old data deleted, a person erased by phone number           | yes            | yes            |
| Silent listening for supervisors                            | yes            | yes            |
| Inbox with notes, tags, person in charge, done              | yes            | partly         |
| Contacts recognised when they call                          | yes            | yes            |
| Contact page: notes, calls, do not call, erase              | yes            | yes            |
| [Knowledge pages](knowledge.md): write, search, import      | yes            | yes            |
| Greetings read from typed text (English, French)            | yes            | yes            |
| Live view, analytics                                        | yes            | partly         |
| Webhooks and API keys                                       | yes            | yes            |
| Several organizations per person                            | yes            | yes            |
| Roles: owner, admin, supervisor, agent                      | yes, fixed     | yes            |
| Invitations, password reset and address check by email      | yes            | yes            |
| Buying and releasing Twilio numbers in the app              | yes            | copy of Twilio |
| A number and minutes included in the plan                   | yes            | copy of Twilio |
| Interface in English and French, light and dark, phone-size | yes            | by eye         |

## Not there yet

| Missing                                        | Note                                                           |
| ---------------------------------------------- | -------------------------------------------------------------- |
| Mobile and desktop apps                        | The page works on a phone screen but does not ring when closed |
| HubSpot, Salesforce and other ready-made links | Webhooks and API only                                          |
| Transfer to an outside number                  | Next step in the engine: an outbound leg in the same room      |
| Coaching (whisper)                             |                                                                |
| Text messages, WhatsApp                        |                                                                |
| Paying for a subscription                      | The limits of a plan exist, the payment does not               |
| Sending company documents for French numbers   | Done in the Twilio console                                     |
| Power dialer, multi-level menus                |                                                                |
| Transcription, summaries, AI voice agents      | An agent would join the room like the media worker does        |
| Emergency calls                                | Not supported. Tell your team to use a normal phone            |
