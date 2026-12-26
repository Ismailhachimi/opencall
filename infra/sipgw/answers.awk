# "... response '401' received from 'sip:carrier' on registration attempt to 'sip:user@carrier', ..."
# becomes the global variable ANSWER_user_carrier = 401. No answer at all is 0.
/registration attempt to 'sips?:/ {
  account = $0
  sub(/.*registration attempt to 'sips?:/, "", account)
  sub(/'.*/, "", account)
  gsub(/[^A-Za-z0-9]/, "_", account)
  code = 0
  if (/403 Forbidden/) code = 403
  else if (match($0, /'[0-9][0-9][0-9]'/)) code = substr($0, RSTART + 1, 3)
  system("asterisk -rx 'dialplan set global ANSWER_" account " " code "' >/dev/null")
}
