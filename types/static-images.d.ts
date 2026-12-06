// A picture imported into a page (app/page.tsx imports the landing
// screenshots so each gets an address that changes with the picture).
// Next writes these types into next-env.d.ts, which is not kept in the
// repository, so the pipeline's typecheck needs them here.
declare module "*.png" {
  const content: import("next/image").StaticImageData;
  export default content;
}
