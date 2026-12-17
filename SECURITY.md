# Security and privacy

Report a suspected vulnerability privately: on the repository's **Security** tab, choose **Report a vulnerability**. Do not open a public issue for it. Include the affected commit, operating system and Blender version, a description of the impact and reproduction steps using a synthetic input. Omit recordings, credentials and local usernames.

## Local processing

Cantus uses Blender's bundled decoder to read a local audio file. The app launches Blender in background and offline mode, disables automatic script execution and gives each build a temporary settings directory. Treat external files and executables as untrusted. Select a Blender installation you trust.

Output folders include a numerical summary of the recording. A failed build can leave local file paths in diagnostics. Inspect a file before sending it outside the project. The default Projects directory is excluded from version control.

Workflow checks run on GitHub-hosted runners with read access to the repository. No custom secrets are required. Secret scanning with push protection and Dependabot alerts are on, so a push containing a recognised credential is refused. Keep sensitive recordings and generated project files out of CI.
