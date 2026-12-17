type ShareDialogElements = {
  dialog: HTMLDialogElement;
  urlInput: HTMLInputElement;
  blueskyLink: HTMLAnchorElement;
  twitterLink: HTMLAnchorElement;
  redditLink: HTMLAnchorElement;
  fbLink: HTMLAnchorElement;
};

let dialogElements: ShareDialogElements | undefined;

const COPY_LABEL = 'Copy';
const SHARE_HINT = 'Use this URL to share your ambigram with others';

function getDialog(): ShareDialogElements {
  if (dialogElements) {
    return dialogElements;
  }

  const dialog = document.createElement('dialog');
  dialog.className = 'dialog share-dialog';

  const header = document.createElement('div');
  header.className = 'dialog-header';

  const headerRow = document.createElement('div');
  headerRow.className = 'dialog-header-row';

  const title = document.createElement('h2');
  title.className = 'dialog-title';
  title.textContent = 'Share';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'dialog-close';
  closeBtn.textContent = '✕';
  closeBtn.setAttribute('aria-label', 'Close share dialog');
  closeBtn.addEventListener('click', () => dialog.close());

  headerRow.appendChild(title);
  headerRow.appendChild(closeBtn);
  header.appendChild(headerRow);

  const hint = document.createElement('p');
  hint.className = 'dialog-hint';
  hint.setAttribute('role', 'status');
  hint.textContent = SHARE_HINT;
  header.appendChild(hint);

  const row = document.createElement('div');
  row.className = 'share-dialog-row';

  const urlInput = document.createElement('input');
  urlInput.type = 'text';
  urlInput.readOnly = true;
  urlInput.className = 'share-dialog-url';
  urlInput.setAttribute('aria-label', 'Shareable URL');
  urlInput.addEventListener('focus', () => urlInput.select());

  const copyButton = document.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'share-dialog-copy';
  copyButton.setAttribute('aria-live', 'polite');
  copyButton.textContent = COPY_LABEL;

  let copyAttempt = 0;
  let resetTimer: number | undefined;
  const resetFeedback = () => {
    window.clearTimeout(resetTimer);
    copyButton.textContent = COPY_LABEL;
    if (hint.textContent !== SHARE_HINT) hint.textContent = SHARE_HINT;
  };

  dialog.addEventListener('close', () => {
    copyAttempt++;
    resetFeedback();
  });

  copyButton.addEventListener('click', async () => {
    const attempt = ++copyAttempt;
    try {
      await navigator.clipboard.writeText(urlInput.value);
    } catch {
      if (attempt !== copyAttempt || !dialog.open) return;
      resetFeedback();
      urlInput.focus();
      urlInput.select();
      hint.textContent = 'Could not copy automatically. Use Copy on the selected link.';
      return;
    }

    if (attempt !== copyAttempt || !dialog.open) return;
    window.clearTimeout(resetTimer);
    if (hint.textContent !== SHARE_HINT) hint.textContent = SHARE_HINT;
    copyButton.textContent = '✓ Copied!';
    resetTimer = window.setTimeout(resetFeedback, 1500);
  });

  row.appendChild(urlInput);
  row.appendChild(copyButton);

  const socialRow = document.createElement('div');
  socialRow.className = 'share-dialog-social';

  const socialLabel = document.createElement('span');
  socialLabel.className = 'share-dialog-social-label';
  socialLabel.textContent = 'Share on';
  socialRow.appendChild(socialLabel);

  const blueskyLink = document.createElement('a');
  blueskyLink.className = 'share-dialog-social-btn share-dialog-social-btn--bluesky';
  blueskyLink.textContent = 'Bluesky';
  blueskyLink.setAttribute('aria-label', 'Share on Bluesky');
  blueskyLink.target = '_blank';
  blueskyLink.rel = 'noopener noreferrer';
  socialRow.appendChild(blueskyLink);

  const twitterLink = document.createElement('a');
  twitterLink.className = 'share-dialog-social-btn share-dialog-social-btn--twitter';
  twitterLink.textContent = 'Twitter/X';
  twitterLink.setAttribute('aria-label', 'Share on Twitter/X');
  twitterLink.target = '_blank';
  twitterLink.rel = 'noopener noreferrer';
  socialRow.appendChild(twitterLink);

  const redditLink = document.createElement('a');
  redditLink.className = 'share-dialog-social-btn share-dialog-social-btn--reddit';
  redditLink.textContent = 'Reddit';
  redditLink.setAttribute('aria-label', 'Share on Reddit');
  redditLink.target = '_blank';
  redditLink.rel = 'noopener noreferrer';
  socialRow.appendChild(redditLink);

  const fbLink = document.createElement('a');
  fbLink.className = 'share-dialog-social-btn share-dialog-social-btn--facebook';
  fbLink.textContent = 'Facebook';
  fbLink.setAttribute('aria-label', 'Share on Facebook');
  fbLink.target = '_blank';
  fbLink.rel = 'noopener noreferrer';
  socialRow.appendChild(fbLink);

  dialog.appendChild(header);
  dialog.appendChild(row);
  dialog.appendChild(socialRow);

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) {
      dialog.close();
    }
  });

  document.body.appendChild(dialog);

  dialogElements = {
    dialog,
    urlInput,
    blueskyLink,
    twitterLink,
    redditLink,
    fbLink,
  };
  return dialogElements;
}

export function openShareDialog(url: string): void {
  const elements = getDialog();
  const { dialog, urlInput, blueskyLink, twitterLink, redditLink, fbLink } = elements;

  urlInput.value = url;
  const shareUrl = encodeURIComponent(url);
  const shareTitle = encodeURIComponent(document.title);

  blueskyLink.href = `https://bsky.app/intent/compose?text=${shareUrl}`;
  twitterLink.href = `https://x.com/intent/tweet?text=${shareUrl}`;
  redditLink.href = `https://www.reddit.com/submit?url=${shareUrl}&title=${shareTitle}`;
  fbLink.href = `https://www.facebook.com/sharer/sharer.php?u=${shareUrl}&t=${shareTitle}`;

  dialog.showModal();
  urlInput.focus();
  urlInput.select();
}
