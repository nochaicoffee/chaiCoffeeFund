/**
 * The key of "everything" in InPageFilter's `views` and `picks`: no choice in the address, or one that matches nothing. It lives apart from
 * InPageFilter because the server pages build their keys with it, and a value exported by a "use client" file reaches the server as a
 * reference, not as the string, which left "All" blank.
 */
export const NO_PICK = "all";
