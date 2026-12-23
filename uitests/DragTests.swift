import XCTest
final class DragTests: XCTestCase {
  let app = XCUIApplication()
  func drag(_ p: [[Double]]) { var e: NSError?; XCTAssertTrue(DZDrag(p.map { $0.map { NSNumber(value: $0) } }, &e), "\(String(describing: e))") }
  func open(_ name: String) -> (x: Double, top: Double, h: Double) {
    continueAfterFailure = true
    app.launchEnvironment["OUT"] = "/tmp/dz-out/\(name).json"; app.launch()
    let c = app.webViews.textViews.firstMatch; XCTAssertTrue(c.waitForExistence(timeout: 30))
    c.tap(); XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 10), "no keyboard")
    c.typeText("draft"); Thread.sleep(forTimeInterval: 0.8)
    return (Double(c.frame.midX), Double(c.frame.minY) - 14, Double(app.frame.height))
  }
  func finish(_ name: String) {
    Thread.sleep(forTimeInterval: 1.4)
    try? XCUIScreen.main.screenshot().pngRepresentation.write(to: URL(fileURLWithPath: "/tmp/dz-out/\(name).png"))
  }
  func five(_ name: String, control: Bool) {
    if control { app.launchEnvironment["CONTROL"] = "1" }
    let g = open(name)
    for _ in 0..<5 { drag([[g.x, g.top - 180, 0], [g.x, g.top + 150, 0.6], [g.x, g.top - 60, 1.0]]); Thread.sleep(forTimeInterval: 0.5) }
    finish(name)
  }
  func test1Five() { five("five", control: false) }
  func test2Control() { five("five-control", control: true) }
  func test3Dismiss() { let g = open("d1"); drag([[g.x, g.top - 180, 0], [g.x, g.h - 4, 1.0]]); finish("d1") }
  func test4Dismiss() { let g = open("d2"); drag([[g.x, g.top - 180, 0], [g.x, g.h - 4, 1.0]]); finish("d2") }
}
