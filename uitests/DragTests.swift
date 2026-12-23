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
  func test0Warm() { let g = open("warm"); drag([[g.x, g.top - 180, 0], [g.x, g.h - 4, 1.0]]); finish("warm") }
  func test1Dismiss() { let g = open("dismiss"); drag([[g.x, g.top - 180, 0], [g.x, g.h - 4, 1.0]]); finish("dismiss") }
  func test2Reverse() {
    let g = open("reverse")
    drag([[g.x, g.top - 180, 0], [g.x, g.top + 170, 0.7], [g.x, g.top + 170, 0.9], [g.x, g.top - 60, 1.4]]); finish("reverse")
    drag([[g.x, g.top - 180, 0], [g.x, g.h - 4, 1.0]]); finish("reverse-then-dismiss-shot")
  }
  func test3Hold() {
    let g = open("holdlow")
    drag([[g.x, g.top - 180, 0], [g.x, g.top + 140, 0.6], [g.x, g.top + 140, 1.4]]); finish("holdlow")
  }
  func test4TranscriptOnly() { let g = open("transcript"); drag([[g.x, g.top - 260, 0], [g.x, g.top - 60, 0.5]]); drag([[g.x, g.top - 60, 0], [g.x, g.top - 260, 0.5]]); finish("transcript") }
  func test5FromComposer() { let g = open("composer"); drag([[g.x, g.top + 30, 0], [g.x, g.h - 4, 0.7]]); finish("composer") }
  func test6Reopen() {
    let g = open("reopen"); drag([[g.x, g.top - 180, 0], [g.x, g.h - 4, 0.6]]); Thread.sleep(forTimeInterval: 1.2)
    app.webViews.textViews.firstMatch.tap(); Thread.sleep(forTimeInterval: 1.2); app.webViews.textViews.firstMatch.typeText("more"); finish("reopen")
  }
  func test8Repeat() {
    let g = open("repeat")
    for _ in 0..<3 { drag([[g.x, g.top - 180, 0], [g.x, g.top + 150, 0.6], [g.x, g.top - 60, 1.0]]); Thread.sleep(forTimeInterval: 0.5) }
    app.webViews.textViews.firstMatch.typeText("more"); finish("repeat")
  }
  func test9Diagonal() { let g = open("sideways"); drag([[g.x - 60, g.top - 150, 0], [g.x + 90, g.top - 120, 0.5]]); finish("sideways") }
  func test7Flick() { let g = open("flick"); drag([[g.x, g.top - 120, 0], [g.x, g.h - 30, 0.25]]); finish("flick") }
  func testFive() {
    let g = open("five")
    for _ in 0..<5 { drag([[g.x, g.top - 180, 0], [g.x, g.top + 150, 0.6], [g.x, g.top - 60, 1.0]]); Thread.sleep(forTimeInterval: 0.5) }
    app.webViews.textViews.firstMatch.typeText("more"); finish("five")
  }
}
