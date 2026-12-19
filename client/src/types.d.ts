declare module 'country-list' {
  const lib: {
    getData(): Array<{ code: string; name: string }>;
    getName(code: string): string | undefined;
    getCode(name: string): string | undefined;
    getNames(): string[];
    getCodes(): string[];
  };
  export default lib;
}
