// SPDX-License-Identifier: AGPL-3.0-or-later
const cross = document.getElementById('cross');
cross.innerHTML = window.pomeloUi.icon('close');
window.putAway.onNear((near) => cross.classList.toggle('near', near));
