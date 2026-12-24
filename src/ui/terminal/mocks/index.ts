// Stand-ins for services the terminal does not have yet.
//
// - All of them live in this folder and leave it through this file only.
// - Each implements a type its feature declares, and is chosen in one place
//   of that feature: support/supportTransport.ts (the agent and the desk, a
//   line each), review/reviewChecks.ts, review/reviewTransport.ts. Nothing
//   else imports from here.
// - They answer in this tab, send nothing anywhere and keep their texts here,
//   out of the product's translations.
//
// To remove them, delete this folder: the type check then points at each of
// those lines, where the real service goes.
export { mockReviewTransport } from './reviewAnswers';
export { mockReviewChecks } from './reviewChecks';
export { mockSupportAgent, mockSupportDesk } from './support';
