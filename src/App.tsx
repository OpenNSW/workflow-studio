import { Theme, Heading, Text, Flex } from '@radix-ui/themes'

export function App() {
  return (
    <Theme appearance="inherit" accentColor="indigo" radius="medium">
      <Flex direction="column" gap="2" p="6">
        <Heading>Workflow Studio</Heading>
        <Text color="gray">Visual editor for OpenNSW workflows.</Text>
      </Flex>
    </Theme>
  )
}
