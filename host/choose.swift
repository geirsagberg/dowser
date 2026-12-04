// Asks the on-device Apple Intelligence model which source location renders a piece of page text.
// Reads a JSON request on stdin and writes {"candidate": n} to stdout, where n is 1-based and 0 means none.

import Foundation
import FoundationModels

struct Request: Decodable {
  struct Candidate: Decodable {
    let path: String
    let line: Int
    let snippet: String
  }
  let text: String
  let url: String
  let nearby: [String]
  let candidates: [Candidate]
}

@Generable
struct Choice: Encodable {
  @Guide(description: "The number of the candidate that renders the text on this page, or 0 if none clearly does")
  let candidate: Int
}

let request = try JSONDecoder().decode(Request.self, from: FileHandle.standardInput.readDataToEndOfFile())
guard case .available = SystemLanguageModel.default.availability else {
  FileHandle.standardError.write(Data("The on-device model is not available.\n".utf8))
  exit(1)
}

let candidates = request.candidates.enumerated().map { index, candidate in
  "Candidate \(index + 1): \(candidate.path), line \(candidate.line)\n\(candidate.snippet)"
}
let prompt = """
  A web page at \(request.url) shows the text "\(request.text)".
  Other text near it on the page: \(request.nearby.map { "\"\($0)\"" }.joined(separator: ", ")).
  The text appears in several source files. Which candidate renders it on this page?

  \(candidates.joined(separator: "\n\n"))
  """

let session = LanguageModelSession(
  instructions: "You match text on a web page to the source code that renders it. Prefer page markup and components over tests, data and prototypes."
)
let response = try await session.respond(to: prompt, generating: Choice.self)
FileHandle.standardOutput.write(try JSONEncoder().encode(response.content))
