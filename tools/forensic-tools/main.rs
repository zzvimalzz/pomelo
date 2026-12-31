// SPDX-License-Identifier: AGPL-3.0-or-later
// Takes the place of binwalk's main.rs: scans one file and prints what it finds as JSON.
fn main() {
    let path = std::env::args().nth(1).unwrap();
    let data = std::fs::read(&path).unwrap();
    let bw = binwalk::Binwalk::new();
    let out: Vec<_> = bw.scan(&data).iter()
        .map(|r| serde_json::json!({"offset": r.offset, "name": r.name, "size": r.size, "confidence": r.confidence, "description": r.description}))
        .collect();
    println!("{}", serde_json::Value::from(out));
}
