// Rules for deleting an account. Nothing here touches the page: the storage and
// Supabase come from outside, so tests can use fake ones. deleting-screen.js
// connects it to the app.
//
// Only a clear "yes" counts. No answer, an error or anything strange is not proof,
// and then nothing is removed from a device.

// Phone keyboards change capitals and add spaces.
const isDeleteWord = (text) => text.trim().toLowerCase() === "delete";

// Deletes the account with this number. Returns true if it is certainly gone.
//
// The server finds the account from the login, so the login has to be the one of
// this account. Someone may have signed in again in the meantime, with the same
// email but a new account. That one is never deleted: then this only asks about the
// old account. The same question also settles a lost answer.
async function deleteAccount({ userId, getLogin, api }) {
  try {
    const login = await getLogin(); // { userId, token } or null
    if (login?.userId === userId && await api.deleteAccount(login.token) === true) return true;
  } catch { /* the answer got lost, or there was none */ }
  return isDeleted(userId, api);
}

// True only after a clear yes. Never throws.
async function isDeleted(userId, api) {
  try {
    return await api.isAccountDeleted(userId) === true;
  } catch {
    return false;
  }
}

// The number of the account that the data on this device belongs to, or null. Data
// that was made without an account has none, so it is never asked about.
const ownerOf = (data) => data?.sync?.userId ?? null;

// The number of the account if the data here belongs to a deleted one, or null.
async function findDeletedOwner(data, api) {
  const owner = ownerOf(data);
  return owner !== null && await isDeleted(owner, api) ? owner : null;
}

// ---------- Supabase ----------

function createDeleteApi(client) {
  const answer = ({ data, error }) => {
    if (error) throw new Error("Request failed");
    return data;
  };
  return {
    // With exactly this login, also if another one is saved by now.
    deleteAccount: async (token) =>
      answer(await client.rpc("delete_account").setHeader("Authorization", `Bearer ${token}`)),
    isAccountDeleted: async (userId) => answer(await client.rpc("is_account_deleted", { account: userId })),
  };
}

// The saved login, renewed first if needed.
async function readLogin(client) {
  const { data } = await client.auth.getSession();
  return data.session && { userId: data.session.user.id, token: data.session.access_token };
}
