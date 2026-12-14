export interface LanguageTemplate {
  id: string;
  displayName: string;
  prerequisite: string;
  gitignore: string[];
  starterFiles: (slug: string) => Record<string, string>;
  solutionFiles: (slug: string, chapterId: string) => Record<string, string>;
}

const VERIFY_WORKFLOW_YAML = `name: Handrail Verify
on: [push]
jobs:
  verify:
    uses: handrail-learn/verify-action/.github/workflows/reusable-verify.yml@v1
`;

const TEMPLATES: Record<string, LanguageTemplate> = {
  go: {
    id: 'go',
    displayName: 'Go',
    prerequisite: 'Go 1.22+',
    gitignore: ['app', '*.exe', '*.bin'],
    starterFiles: (slug) => ({
      'handrail.yaml': `build: ["go", "build", "-o", "app", "."]
run:
  default: ["./app"]
  windows: ["app.exe"]
`,
      '.github/workflows/verify.yml': VERIFY_WORKFLOW_YAML,
      'go.mod': `module handrail.dev/${slug}

go 1.22
`,
      'main.go': `package main

import "fmt"

func main() {
\tfmt.Println("${slug} Go starter ready.")
}
`,
      'README.md': `# ${slug} (Go Starter)

Run your app locally:
\`\`\`bash
go run .
\`\`\`
`,
    }),
    solutionFiles: (slug, chapterId) => ({
      'main.go': `// Reference Go solution for ${slug} (${chapterId})
package main

import "fmt"

func main() {
\tfmt.Println("Chapter ${chapterId} reference solution")
}
`,
    }),
  },

  python: {
    id: 'python',
    displayName: 'Python',
    prerequisite: 'Python 3.11+',
    gitignore: ['__pycache__/', '*.pyc', '.venv/', 'venv/'],
    starterFiles: (slug) => ({
      'handrail.yaml': `build: ["python3", "-m", "py_compile", "app/main.py"]
run:
  default: ["python3", "-m", "app.main"]
  windows: ["python", "-m", "app.main"]
`,
      '.github/workflows/verify.yml': VERIFY_WORKFLOW_YAML,
      'pyproject.toml': `[project]
name = "${slug}"
version = "0.1.0"
requires-python = ">=3.11"
dependencies = []
`,
      'app/__init__.py': '',
      'app/main.py': `def main():
    print("${slug} Python starter ready.")


if __name__ == "__main__":
    main()
`,
      'README.md': `# ${slug} (Python Starter)

Run your app locally:
\`\`\`bash
python3 -m app.main
\`\`\`
`,
    }),
    solutionFiles: (slug, chapterId) => ({
      'main.py': `# Reference Python solution for ${slug} (${chapterId})
def main():
    print("Chapter ${chapterId} reference solution")


if __name__ == "__main__":
    main()
`,
    }),
  },

  javascript: {
    id: 'javascript',
    displayName: 'JavaScript',
    prerequisite: 'Node.js 20+',
    gitignore: ['node_modules/', 'dist/'],
    starterFiles: (slug) => ({
      'handrail.yaml': `build: ["node", "--check", "src/index.js"]
run:
  default: ["node", "src/index.js"]
`,
      '.github/workflows/verify.yml': VERIFY_WORKFLOW_YAML,
      'package.json': JSON.stringify(
        {
          name: slug,
          version: '0.1.0',
          private: true,
          type: 'module',
          scripts: {
            start: 'node src/index.js',
          },
        },
        null,
        2,
      ) + '\n',
      'src/index.js': `function main() {
  console.log('${slug} JavaScript starter ready.');
}

main();
`,
      'README.md': `# ${slug} (JavaScript Starter)

Run your app locally:
\`\`\`bash
node src/index.js
\`\`\`
`,
    }),
    solutionFiles: (slug, chapterId) => ({
      'index.js': `// Reference JavaScript solution for ${slug} (${chapterId})
export function main() {
  console.log('Chapter ${chapterId} reference solution');
}

main();
`,
    }),
  },

  typescript: {
    id: 'typescript',
    displayName: 'TypeScript',
    prerequisite: 'Node.js 20+ & TypeScript',
    gitignore: ['node_modules/', 'dist/'],
    starterFiles: (slug) => ({
      'handrail.yaml': `build: ["npx", "tsc"]
run:
  default: ["node", "dist/index.js"]
`,
      '.github/workflows/verify.yml': VERIFY_WORKFLOW_YAML,
      'package.json': JSON.stringify(
        {
          name: slug,
          version: '0.1.0',
          private: true,
          type: 'module',
          scripts: {
            build: 'tsc',
            start: 'node dist/index.js',
          },
          devDependencies: {
            typescript: '^5.7.0',
          },
        },
        null,
        2,
      ) + '\n',
      'tsconfig.json': JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2022',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            outDir: 'dist',
            rootDir: 'src',
            strict: true,
          },
          include: ['src/**/*'],
        },
        null,
        2,
      ) + '\n',
      'src/index.ts': `function main(): void {
  console.log('${slug} TypeScript starter ready.');
}

main();
`,
      'README.md': `# ${slug} (TypeScript Starter)

Build & run locally:
\`\`\`bash
npm install
npm run build
npm start
\`\`\`
`,
    }),
    solutionFiles: (slug, chapterId) => ({
      'index.ts': `// Reference TypeScript solution for ${slug} (${chapterId})
export function main(): void {
  console.log('Chapter ${chapterId} reference solution');
}

main();
`,
    }),
  },

  java: {
    id: 'java',
    displayName: 'Java',
    prerequisite: 'JDK 21+',
    gitignore: ['target/', 'out/', '*.class', '*.jar'],
    starterFiles: (slug) => ({
      'handrail.yaml': `build: ["javac", "-d", "out", "src/Main.java"]
run:
  default: ["java", "-cp", "out", "Main"]
`,
      '.github/workflows/verify.yml': VERIFY_WORKFLOW_YAML,
      'src/Main.java': `public class Main {
    public static void main(String[] args) {
        System.out.println("${slug} Java starter ready.");
    }
}
`,
      'README.md': `# ${slug} (Java Starter)

Compile & run locally:
\`\`\`bash
javac -d out src/Main.java
java -cp out Main
\`\`\`
`,
    }),
    solutionFiles: (slug, chapterId) => ({
      'Main.java': `// Reference Java solution for ${slug} (${chapterId})
public class Main {
    public static void main(String[] args) {
        System.out.println("Chapter ${chapterId} reference solution");
    }
}
`,
    }),
  },

  rust: {
    id: 'rust',
    displayName: 'Rust',
    prerequisite: 'Rust 1.78+ (Cargo)',
    gitignore: ['target/', 'Cargo.lock'],
    starterFiles: (slug) => ({
      'handrail.yaml': `build: ["cargo", "build", "--release"]
run:
  default: ["./target/release/${slug}"]
  windows: ["target/release/${slug}.exe"]
`,
      '.github/workflows/verify.yml': VERIFY_WORKFLOW_YAML,
      'Cargo.toml': `[package]
name = "${slug}"
version = "0.1.0"
edition = "2021"

[dependencies]
`,
      'src/main.rs': `fn main() {
    println!("${slug} Rust starter ready.");
}
`,
      'README.md': `# ${slug} (Rust Starter)

Build & run locally:
\`\`\`bash
cargo run
\`\`\`
`,
    }),
    solutionFiles: (slug, chapterId) => ({
      'main.rs': `// Reference Rust solution for ${slug} (${chapterId})
fn main() {
    println!("Chapter ${chapterId} reference solution");
}
`,
    }),
  },
};

const ALIASES: Record<string, string> = {
  js: 'javascript',
  node: 'javascript',
  ts: 'typescript',
  py: 'python',
  rs: 'rust',
};

export const SUPPORTED_LANGUAGES = Object.keys(TEMPLATES);

export function normalizeLanguage(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  return ALIASES[cleaned] || cleaned;
}

export function getLanguageTemplate(rawLang: string): LanguageTemplate {
  const lang = normalizeLanguage(rawLang);
  const tmpl = TEMPLATES[lang];
  if (!tmpl) {
    throw new Error(
      `Unsupported language '${rawLang}'. Supported languages: ${SUPPORTED_LANGUAGES.join(', ')}`,
    );
  }
  return tmpl;
}

export function parseLanguagesOption(input?: string): string[] {
  if (!input || !input.trim()) {
    return ['go', 'python'];
  }
  const seen = new Set<string>();
  for (const part of input.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tmpl = getLanguageTemplate(trimmed);
    seen.add(tmpl.id);
  }
  if (seen.size === 0) {
    return ['go', 'python'];
  }
  return Array.from(seen);
}
