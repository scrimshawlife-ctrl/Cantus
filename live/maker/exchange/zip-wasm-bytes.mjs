// Normal builds do not embed the experimental Rust ZIP module. The pilot
// build replaces this virtual module with the checked-in Wasm artifact encoded
// as base64; keeping the stub lets ordinary source builds ignore the pilot.
export default null;
