import { icon } from "./icons";
import { esc, helpPage, type Viewer } from "./shell";

type Faq = readonly (readonly [question: string, answer: string])[];

const SECTIONS: readonly (readonly [title: string, faq: Faq])[] = [
  [
    "Encryption",
    [
      ["Who can read my messages?", "In an encrypted chat, only the people in it. Messages are locked in your browser and opened on their devices. OrkaChat's server, its admins and Google can't read them. New direct and group chats start encrypted once everyone in them has a recovery PIN. Until then they start unencrypted, so people can chat right away. New channels always start encrypted."],
      ["How do I turn encryption on?", "Set your recovery PIN, then press the open lock at the top of the chat and choose Turn encryption on. In a direct chat either of you can do this once you have both opened OrkaChat. In a group, only its owner can. In a channel, only an admin who is a member can."],
      ["How do I know if a chat is encrypted?", "Look at the lock at the top of the chat. A closed lock means it's encrypted, and an open lock with \"Not encrypted\" means it isn't. Press it to see how the chat is protected."],
      ["What does \"Same key\" mean?", "New members of that group or channel can also read what was sent before they joined. The chat is still encrypted, but this is somewhat less secure."],
      ["What can't encryption protect me from?", "Anyone in the chat can copy what they read, or report it to an admin. OrkaChat also delivers the code that does the encrypting, so you still have to trust whoever runs it."],
      ["What does the server still see?", "Who is in a chat and its name, who sent something and when, how big it is, when you're online or typing, and how far you have read. It also sees which Google Drive files are linked in a chat, and what you type after @ to search for files."],
    ],
  ],
  [
    "Recovery PIN",
    [
      ["What is the recovery PIN for?", "It brings your encrypted messages back on a new device. Set or change it in Settings, under Encrypted messages. It needs at least 12 characters, and letters and numbers both work."],
      ["What if I forget my PIN?", "On a device where you can still read your messages, open Settings and choose a new PIN. If you lose the PIN and all your devices, your old messages are gone. Nobody can recover them, not even an admin, so keep the PIN in a password manager."],
      ["What happens after too many wrong tries?", "After 10 wrong tries the PIN is locked for good. Use another device to unlock your messages, then set a new PIN there."],
    ],
  ],
  [
    "New devices",
    [
      ["Why can't I read my messages on a new device?", "Each browser counts as a device with its own keys. On a new one, first enter a code from your authenticator app. Then use your recovery PIN, or approve it from a device you already use. If OrkaChat is already unlocked at its other address in the same browser, you can unlock from there without a code or PIN. Chats that aren't encrypted work right away."],
      ["How do I approve a new device?", "On the new device, choose Show a code. On your other device, press Review in the notice above your chats and type that code. Only do this if you are setting up a device right now, and never use a code someone sent you."],
      ["What does \"Start fresh\" do?", "It lets you chat again without a PIN or another device. Your old messages can't be read there, your current PIN stops working, and your other devices are locked until you unlock them again."],
      ["I lost a device. What should I do?", "Open Settings, find it under Your devices and choose Remove. It can't read new messages any more, but messages it already opened may stay on it."],
    ],
  ],
  [
    "Verifying a person",
    [
      ["Why should I verify someone?", "It makes sure nobody else's device is in your chat with them."],
      ["How do I verify someone?", "Open your direct chat, press the lock and choose Verify. Call or meet the person, have them open the same screen, and read the code to each other. If the codes and the numbers of devices match, choose The codes match. Don't send the code in the chat."],
      ["Why did a chat tell me someone's keys changed?", "They added a device or started fresh, or someone else added a device to their account. If you had verified them, that is cleared. Ask them about it, then compare codes again."],
    ],
  ],
  [
    "Turning encryption off",
    [
      ["Who can turn encryption off?", "In a direct chat, both of you have to agree. In a group, only its owner can. In a channel, only an admin who is a member can."],
      ["What changes when it's off?", "OrkaChat's server and whoever runs it can read new messages. New files are shared with everyone in the chat in Google Drive. Messages and files already sent stay encrypted, and the chat shows a notice."],
      ["Can it be turned on again?", "Yes. In a direct chat, either of you can do it. In groups and channels, it's the same people who can turn it off. Messages sent while it was off stay readable by the server."],
    ],
  ],
  [
    "Files",
    [
      ["What can I send?", "PDF, CSV, PNG, JPG, XLSX, DOC and DOCX files, up to 10 MB each and 10 per message."],
      ["Where are my files kept?", "In Google Drive. In an encrypted chat they are encrypted first, so Google can't read them or see their names. In a chat that isn't encrypted, they are kept as normal files and shared with its members."],
      ["Why can't someone open a Drive file I linked?", "Linking a file doesn't share it. Google checks who may open it, so share it with them in Google Drive."],
    ],
  ],
  [
    "Reports and admins",
    [
      ["How do I report something?", "For one message, open More on the message and choose Report. For a whole chat, use the 3 dots next to it. Nobody in the chat is told."],
      ["What do admins get when I report?", "A readable copy of the message, or of the latest 20 messages you can read in the chat, yours included. They also see who sent them and when, the names of attached files, your name and your note."],
      ["Can admins read my chats?", "No, not on their screens, unless they are in the chat or someone reports it. In chats that aren't encrypted, whoever runs OrkaChat's server could read the messages."],
      ["What else can admins do?", "They manage channels and the Drive folders people can link from. After a report, they can warn or suspend people."],
    ],
  ],
];

const card = ([title, faq]: (typeof SECTIONS)[number]): string =>
  `<section class="ok-card"><div class="card-head"><h2>${esc(title)}</h2></div>` +
  `${faq.map(([q, a]) => `<details class="faq"><summary>${esc(q)}${icon("down")}</summary><p>${esc(a)}</p></details>`).join("")}</section>`;

export const faqPage = (viewer: Viewer): string => helpPage(viewer, "faq", SECTIONS.map(card).join(""));
