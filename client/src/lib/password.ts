/** Client-side mirror of the server password policy, shown as friendly live hints. */
export function passwordProblems(password: string): Array<{ label: string; ok: boolean }> {
  return [
    { label: 'At least 10 characters', ok: password.length >= 10 },
    { label: 'One uppercase letter', ok: /[A-Z]/.test(password) },
    { label: 'One lowercase letter', ok: /[a-z]/.test(password) },
    { label: 'One number', ok: /\d/.test(password) },
  ];
}

export function passwordValid(password: string): boolean {
  return passwordProblems(password).every((p) => p.ok);
}
